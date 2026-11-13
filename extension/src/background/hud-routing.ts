import { sendPrivateChatMessage } from './private-chat';
import browser from '../shared/browser';
import type { BannerMsg, RuntimeMessage } from '../shared/messages';

/** A fullscreen child owns the interactive HUD; frame 0 keeps a synchronized hidden copy. */
const presenters = new Map<number, number>();
const banners = new Map<number, BannerMsg>();

export function hudPresenterFrame(tabId: number): number { return presenters.get(tabId) ?? 0; }

function notifyTop(tabId: number, active: boolean): void {
  void browser.tabs.sendMessage(tabId, { kind: 'hud-presenter', active }, { frameId: 0 }).catch(() => {});
}

/** Only a child can claim presentation, and only the current child can release it. */
export function setHudPresenter(tabId: number, frameId: number, active: boolean): boolean {
  if (frameId <= 0) return false;
  if (active) {
    if (hudPresenterFrame(tabId) === frameId) return false;
    presenters.set(tabId, frameId);
    notifyTop(tabId, true);
    // A banner may predate the child overlay. Its content listener retains this initial state.
    const banner = banners.get(tabId);
    if (banner) sendChild(tabId, frameId, banner);
    return true;
  }
  if (hudPresenterFrame(tabId) !== frameId) return false;
  presenters.delete(tabId);
  notifyTop(tabId, false);
  return true;
}

function sendChild(tabId: number, frameId: number, msg: RuntimeMessage): void {
  void browser.tabs.sendMessage(tabId, msg, { frameId }).catch(() => {
    // A navigated/removed child must not leave the normal HUD permanently hidden.
    if (hudPresenterFrame(tabId) === frameId) {
      presenters.delete(tabId);
      notifyTop(tabId, false);
    }
  });
}

/** Room UI stays per-tab and reaches both the retained top HUD and its active child. */
export function sendHudMessage(tabId: number, msg: RuntimeMessage): void {
  sendPrivateChatMessage(tabId,msg);
  if (msg.kind === 'banner') banners.set(tabId, msg);
  void browser.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {});
  const frameId = hudPresenterFrame(tabId);
  if (frameId !== 0) sendChild(tabId, frameId, msg);
}

/** Focus requests belong solely to the interactive HUD, avoiding two active inputs. */
export function sendToHudPresenter(tabId: number, msg: RuntimeMessage): void {
  const frameId = hudPresenterFrame(tabId);
  if (frameId === 0) {
    void browser.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {});
  } else sendChild(tabId, frameId, msg);
}

export function forgetHudTab(tabId: number): void {
  presenters.delete(tabId);
  banners.delete(tabId);
}
