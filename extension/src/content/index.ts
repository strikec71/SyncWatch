import browser from '../shared/browser';
import { isPlayerPage } from '../shared/player-page';
import { PlayerController } from './player';
import { handleInvite } from './invite';
import { startNavSync } from './navsync';
import { Overlay } from './overlay';
import { FramePresenter } from './frame-presenter';
import { t, setLanguage } from '../shared/i18n';
import type { InviteCandidate } from './invite';
import { loadSettings } from '../shared/settings';
import type { RuntimeMessage } from '../shared/messages';

const controller = new PlayerController();
controller.start();

let overlay: Overlay | null = null;
let overlayEnabled = false;
let videoAvailable = false;
let availabilityVersion = 0;
let pendingInvite: InviteCandidate | null = null;
let invitationVisible = false;
let notice: HTMLElement | null = null;
let noticeShown = false;
function noPlayerNotice(): void {
  if (window.top !== window || !overlayEnabled || videoAvailable || noticeShown) return;
  noticeShown = true;
  notice = document.createElement('div');
  notice.id = 'syncwatch-player-notice';
  notice.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:2147483647;max-width:340px;pointer-events:none';
  const root = notice.attachShadow({mode:'closed'});
  const message = document.createElement('div');
  message.setAttribute('role','status');
  message.style.cssText = 'padding:14px 18px;border-radius:10px;background:rgba(7,9,13,.9);color:white;font:13px/1.5 system-ui';
  message.textContent = t('videoNotFound');
  root.append(message); document.documentElement.append(notice);
  const current = notice;
  window.setTimeout(()=>{current.remove();if(notice===current)notice=null;},6500);
}
window.setTimeout(noPlayerNotice,3500);
let topFullscreen = false;
let receivedMode = false;
let childPresentation = false;
let pageUrl = location.href;
let parentSuspended = false;
let initialBanner: Extract<RuntimeMessage, {kind:'banner'}> | null = null;

const reconcile = async (): Promise<void> => {
  const visible = overlayEnabled && (window.top === window ? invitationVisible || (videoAvailable && isPlayerPage(location.href)) : childPresentation && isPlayerPage(pageUrl));
  if (videoAvailable || !overlayEnabled) { notice?.remove(); notice=null; }
  if (visible && !overlay) {
    const next = new Overlay(window.top === window ? {} : {fullscreen:true,pageUrl}); overlay = next;
    await next.mount();
    if (overlay !== next) { next.unmount(); return; }
    next.setSuspended(parentSuspended);
    if (initialBanner) next.applyBanner(initialBanner);
    if (pendingInvite) { next.offerInvite(pendingInvite); pendingInvite=null; }
  } else if (!visible && overlay) { overlay.unmount(); overlay = null; }
};
void loadSettings().then(async settings => {
  overlayEnabled = settings.overlayEnabled;
  setLanguage(settings.language);
  if (window.top === window) {
    handleInvite(candidate=>{invitationVisible=true;pendingInvite=candidate;if(overlay){overlay.offerInvite(candidate);pendingInvite=null;}},(text,error)=>overlay?.showNotice(text,error));
    startNavSync(() => { void reconcile(); });
    const version = availabilityVersion;
    const result = await browser.runtime.sendMessage({kind:'query-video'}).catch(()=>null) as {available?:boolean}|null;
    if (version === availabilityVersion) videoAvailable = !!result?.available;
  }
  await reconcile();
});
// Push delivery can race top-frame reload and iframe initialization. Querying supplies
// eventual recovery without depending on a cached push to a previous document.
if (window.top === window) {
  let queryingAvailability = false;
  window.setInterval(() => {
    if (!overlayEnabled || queryingAvailability || document.hidden) return;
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
    if (!event.isTrusted || overlay || !topFullscreen || event.key!=='Enter' || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const path=event.composedPath();
    if(path.some(target=>target instanceof HTMLElement && (target.isContentEditable||/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(target.tagName)))) return;
    event.preventDefault(); event.stopImmediatePropagation();
    void browser.runtime.sendMessage({kind:'chat-input-request'}).catch(()=>{});
  },true);
}

browser.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  switch(msg?.kind) {
    case 'video-availability': if(window.top===window){availabilityVersion++;videoAvailable=msg.available;if(!videoAvailable)window.setTimeout(noPlayerNotice,3500);void reconcile();} break;
    case 'apply': controller.applyRemote(msg.action,msg.currentTime,msg.paused,msg.rate); break;
    case 'buffer-control': controller.applyBufferControl(msg.buffering); break;
    case 'sync-time': controller.applyDriftCorrection(msg.currentTime,msg.ts,msg.driftThreshold); break;
    case 'ad-control': controller.applyAdControl(msg.ad); break;
    case 'media-apply': controller.applyMediaSelection(msg.sig); break;
    case 'get-snapshot': sendResponse(controller.snapshot()); break;
    case 'hud-presenter': if (window.top === window) { parentSuspended=msg.active; overlay?.setSuspended(msg.active); } break;
    case 'hud-fullscreen': receivedMode=true; topFullscreen=msg.fullscreen; break;
    case 'banner': initialBanner=msg; break;
  }
});
