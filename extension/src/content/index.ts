import browser from '../shared/browser';
import { PlayerController } from './player';
import { handleInvite } from './invite';
import { startNavSync } from './navsync';
import { Overlay } from './overlay';
import { FramePresenter } from './frame-presenter';
import { loadSettings } from '../shared/settings';
import type { RuntimeMessage } from '../shared/messages';

const controller = new PlayerController();
controller.start();

let overlay: Overlay | null = null;
let overlayEnabled = false;
let topFullscreen = false;
let receivedMode = false;
let childPresentation = false;
let pageUrl = location.href;
let parentSuspended = false;
let initialBanner: Extract<RuntimeMessage, {kind:'banner'}> | null = null;

const reconcile = async (): Promise<void> => {
  const visible = overlayEnabled && (window.top === window || childPresentation);
  if (visible && !overlay) {
    const next = new Overlay(window.top === window ? {} : {fullscreen:true,pageUrl}); overlay = next;
    await next.mount();
    if (overlay !== next) { next.unmount(); return; }
    next.setSuspended(parentSuspended);
    if (initialBanner) next.applyBanner(initialBanner);
  } else if (!visible && overlay) { overlay.unmount(); overlay = null; }
};
void loadSettings().then(settings => { overlayEnabled = settings.overlayEnabled; return reconcile(); }).then(() => {
  if (window.top === window) { handleInvite(candidate=>overlay?.offerInvite(candidate),(text,error)=>overlay?.showNotice(text,error)); startNavSync(); }
});
browser.storage.onChanged.addListener((changes, area) => {
  if(area!=='local'||!changes.settings) return;
  overlayEnabled=(changes.settings.newValue as {overlayEnabled?:boolean}|undefined)?.overlayEnabled??true;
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
