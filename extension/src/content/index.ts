import browser from '../shared/browser';
import { isPlayerPage } from '../shared/player-page';
import { PlayerController } from './player';
import { handleInvite } from './invite';
import { startNavSync } from './navsync';
import { Overlay } from './overlay';
import { isChatShortcut } from './chat-shortcut';
import { FramePresenter } from './frame-presenter';
import { t, setLanguage } from '../shared/i18n';
import type { InviteCandidate } from './invite';
import { loadSettings } from '../shared/settings';
import type { RuntimeMessage, StatusSnapshot } from '../shared/messages';

const controller = new PlayerController();
controller.start();

let overlay: Overlay | null = null;
let overlayEnabled = false;
let overlayPreferenceChanged = false;
let videoAvailable = false;
let availabilityVersion = 0;
let roomActive = false;
let roomStatusVersion = 0;
let initialTopStateLoaded = false;
let pendingInvite: InviteCandidate | null = null;
let invitationVisible = false;
let notice: HTMLElement | null = null;
let noticeShown = false;
function noPlayerNotice(): void {
  if (window.top !== window || !overlayEnabled || !isPlayerPage(location.href) || videoAvailable || roomActive || noticeShown) return;
  noticeShown = true;
  notice = document.createElement('div');
  notice.id = 'syncwatch-player-notice';
  notice.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:2147483647;max-width:340px;pointer-events:auto';
  const root = notice.attachShadow({mode:'closed'});
  const message = document.createElement('div');
  message.setAttribute('role','status');
  message.style.cssText = 'padding:14px 18px;border-radius:10px;background:rgba(7,9,13,.9);color:white;font:13px/1.5 system-ui';
  message.textContent = t('videoNotFound');
  const copy=document.createElement('button');copy.type='button';copy.textContent=t('copyDiagnostics');copy.style.cssText='display:block;margin-top:8px;padding:6px 8px;border:1px solid #666;border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer';
  copy.addEventListener('click',event=>{if(!event.isTrusted)return;void browser.runtime.sendMessage({kind:'get-diagnostics'}).then(report=>navigator.clipboard.writeText(JSON.stringify(report,null,2))).then(()=>copy.textContent=t('diagnosticsCopied')).catch(()=>copy.textContent=t('copyFailed'));});
  message.append(copy);root.append(message); document.documentElement.append(notice);
  const current = notice;
  window.setTimeout(()=>{current.remove();if(notice===current)notice=null;},18000);
}
window.setTimeout(noPlayerNotice,3500);
let topFullscreen = false;
let receivedMode = false;
let childPresentation = false;
let pageUrl = location.href;
let parentSuspended = false;
let initialBanner: Extract<RuntimeMessage, {kind:'banner'}> | null = null;

function hasActiveRoom(status: StatusSnapshot): boolean {
  return status.connected || status.connectionState === 'reconnecting';
}

const reconcile = async (): Promise<void> => {
  const isTop = window.top === window;
  const visible = overlayEnabled && (isTop
    ? invitationVisible || (isPlayerPage(location.href) && (videoAvailable || roomActive || (!initialTopStateLoaded && overlay !== null)))
    : childPresentation && isPlayerPage(pageUrl));
  if (videoAvailable || roomActive || !overlayEnabled) { notice?.remove(); notice=null; noticeShown=false; }
  if (visible && !overlay) {
    const next = new Overlay(isTop ? {} : {fullscreen:true,pageUrl}); overlay = next;
    if (isTop) next.setVideoAvailable(videoAvailable);
    await next.mount();
    if (overlay !== next) { next.unmount(); return; }
    next.setSuspended(parentSuspended);
    if (initialBanner) next.applyBanner(initialBanner);
    if (pendingInvite) { next.offerInvite(pendingInvite); pendingInvite=null; }
  } else if (!visible && overlay) { overlay.unmount(); overlay = null; }
  else if (overlay && isTop) overlay.setVideoAvailable(videoAvailable);
};
void loadSettings().then(async settings => {
  if (!overlayPreferenceChanged) overlayEnabled = settings.overlayEnabled;
  setLanguage(settings.language);
  if (window.top === window) {
    handleInvite(candidate=>{invitationVisible=true;pendingInvite=candidate;if(overlay){overlay.offerInvite(candidate);pendingInvite=null;}},(text,error)=>overlay?.showNotice(text,error));
    startNavSync(() => { void reconcile(); });
    const version = availabilityVersion;
    const statusVersion = roomStatusVersion;
    const [result, status] = await Promise.all([
      browser.runtime.sendMessage({kind:'query-video'}).catch(()=>null) as Promise<{available?:boolean}|null>,
      browser.runtime.sendMessage({kind:'get-status'}).catch(()=>null) as Promise<StatusSnapshot|null>,
    ]);
    if (version === availabilityVersion) videoAvailable = !!result?.available;
    if (status && statusVersion === roomStatusVersion) roomActive = hasActiveRoom(status);
    initialTopStateLoaded = true;
  }
  await reconcile();
});
// Push delivery can race top-frame reload and iframe initialization. Querying supplies
// eventual recovery without depending on a cached push to a previous document.
if (window.top === window) {
  let queryingAvailability = false;
  window.setInterval(() => {
    if (!overlayEnabled || !initialTopStateLoaded || queryingAvailability || document.hidden) return;
    queryingAvailability = true;
    const version = availabilityVersion;
    void browser.runtime.sendMessage({kind:'query-video'}).then((response: unknown) => {
      if (version !== availabilityVersion) return;
      const available = !!(response as {available?:boolean}|null)?.available;
      if (available !== videoAvailable) { videoAvailable = available; void reconcile(); }
    }).catch(()=>{}).finally(()=>{queryingAvailability=false;});
  }, 3000);
}
browser.storage.onChanged.addListener((changes, area) => {
  if(area!=='local'||!changes.settings) return;
  overlayPreferenceChanged = true;
  overlayEnabled=(changes.settings.newValue as {overlayEnabled?:boolean}|undefined)?.overlayEnabled??true;
  if(overlayEnabled && !videoAvailable) window.setTimeout(noPlayerNotice,3500);
  void reconcile();
});
new FramePresenter(active => {
  childPresentation = active;
  void browser.runtime.sendMessage({kind:'hud-presenter',active}).then((response: unknown)=>{
    const url=(response as {pageUrl?:string}|undefined)?.pageUrl;
    if(url && /^https?:\/\//.test(url)) pageUrl=url;
    return reconcile();
  }).catch(()=>{});
});

if (window.top !== window) {
  void browser.runtime.sendMessage({kind:'query-chat-availability'}).then((result:unknown)=>{
    if (!receivedMode) topFullscreen=!!(result as {enabled?:boolean}|undefined)?.enabled;
  }).catch(()=>{});
  // Keyboard events in cross-origin player frames do not bubble into the top page.
  // Only a fullscreen top page may forward a bare Enter to its chat.
  window.addEventListener('keydown', event => {
    if (overlay || !topFullscreen || !isChatShortcut(event)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    void browser.runtime.sendMessage({kind:'chat-input-request'}).catch(()=>{});
  },true);
}

browser.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  switch(msg?.kind) {
    case 'video-availability': if(window.top===window){availabilityVersion++;videoAvailable=msg.available;if(!videoAvailable)window.setTimeout(noPlayerNotice,3500);void reconcile();} break;
    case 'status':
      if (window.top === window) {
        roomStatusVersion++;
        const wasActive = roomActive;
        roomActive = hasActiveRoom(msg);
        if (wasActive && !roomActive && !videoAvailable) window.setTimeout(noPlayerNotice,3500);
        if (roomActive !== wasActive) void reconcile();
      }
      break;
    case 'apply':
      if (!controller.acceptsSource(msg.sourceToken)) break;
      if (msg.epoch && msg.generation !== undefined && !controller.setMediaContext(msg.epoch, msg.generation)) break;
      controller.applyRemote(msg.action, msg.currentTime, msg.paused, msg.rate, msg.applyRate); break;
    case 'buffer-control': controller.applyBufferControl(msg.buffering); break;
    case 'sync-time':
      if (controller.acceptsSource(msg.sourceToken)) controller.applyDriftCorrection(msg.currentTime,msg.ts,msg.driftThreshold);
      break;
    case 'ad-control': controller.applyAdControl(msg.ad); break;
    case 'media-apply':
      if (msg.epoch && msg.generation !== undefined && !controller.setMediaContext(msg.epoch, msg.generation)) break;
      if (msg.navigationId) controller.applyMediaSelection(msg.sig, msg.navigationId);
      break;
    case 'media-cancel': controller.cancelMediaSelection(); break;
    case 'player-health': sendResponse(controller.health()); break;
    case 'room-hold':
      if (!msg.sourceToken || controller.acceptsSource(msg.sourceToken)) controller.setRoomHold(msg.active,msg.paused);
      break;
    case 'media-context': controller.setMediaContext(msg.epoch,msg.generation); break;
    case 'get-snapshot': sendResponse(controller.snapshot()); break;
    case 'hud-presenter': if (window.top === window) { parentSuspended=msg.active; overlay?.setSuspended(msg.active); } break;
    case 'hud-fullscreen': receivedMode=true; topFullscreen=msg.fullscreen; break;
    case 'banner': initialBanner=msg; break;
  }
});
