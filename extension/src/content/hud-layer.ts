/** One top-layer host for every HUD surface, including status, captions and toasts. */
export function isFullscreen(): boolean {
  return !!(document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement);
}

const sleepers = new Map<HTMLElement, number>();
export function wakeSurface(element: HTMLElement, duration = 6000): void {
  const old = sleepers.get(element);
  if (old) window.clearTimeout(old);
  element.dataset.sleeping = 'false';
  sleepers.delete(element);
  const root = element.getRootNode();
  const fullscreen = () => root instanceof ShadowRoot && root.getElementById('hud')?.dataset.fullscreen === 'true';
  if (!fullscreen()) return;
  const timer = window.setTimeout(() => {
    sleepers.delete(element);
    if (!element.isConnected || !fullscreen()) return;
    if (element.matches(':hover') || element.contains(element.getRootNode() instanceof ShadowRoot ? (element.getRootNode() as ShadowRoot).activeElement : document.activeElement)) {
      wakeSurface(element, duration);
    } else element.dataset.sleeping = 'true';
  }, duration);
  sleepers.set(element, timer);
}

export function forgetSurface(element: HTMLElement): void {
  const timer = sleepers.get(element);
  if (timer) window.clearTimeout(timer);
  sleepers.delete(element);
}

export class HudLayer {
  readonly host = document.createElement('div');
  readonly shadow: ShadowRoot;
  private controller = new AbortController();
  private refreshTimers: number[] = [];
  constructor(markup: string, private onMode: (fullscreen: boolean) => void) {
    this.host.id = 'syncwatch-hud';
    this.host.setAttribute('popover', 'manual');
    this.host.style.cssText = 'position:fixed;inset:0;margin:0;border:0;padding:0;width:100%;height:100%;max-width:none;max-height:none;overflow:visible;background:transparent;pointer-events:none;z-index:2147483647;color-scheme:dark;';
    this.shadow = this.host.attachShadow({ mode: 'closed' });
    this.shadow.innerHTML = markup;
  }
  mount(): void {
    document.documentElement.append(this.host);
    this.restack();
    const signal = this.controller.signal;
    for (const event of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(event, this.syncMode, { signal });
    }
    // Site popovers may be newer than our host. Restack once they have opened, without stealing input focus.
    document.addEventListener('toggle', (event) => {
      if (event.target !== this.host && (event as ToggleEvent).newState === 'open' && !this.shadow.activeElement) this.restack();
    }, { capture: true, signal });
    window.addEventListener('pointermove', (event) => {
      // Hover can reveal a panel. Touch taps and gestures belong to the player.
      if (event.pointerType === 'touch' || event.buttons !== 0) return;
      for (const element of this.shadow.querySelectorAll<HTMLElement>('.hud-surface[data-sleeping="true"]')) {
        const r = element.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (event.clientX >= r.left - 12 && event.clientX <= r.right + 12 && event.clientY >= r.top - 12 && event.clientY <= r.bottom + 12) wakeSurface(element);
      }
    }, { capture: true, passive: true, signal });
    this.syncMode();
  }
  private syncMode = (): void => {
    const fullscreen = isFullscreen();
    this.onMode(fullscreen);
    this.restack();
    for (const timer of this.refreshTimers) clearTimeout(timer);
    this.refreshTimers = [50, 250].map(delay => window.setTimeout(() => this.restack(), delay));
  };
  restack(): void {
    if (this.controller.signal.aborted) return;
    const host = this.host as HTMLElement & { showPopover?: () => void; hidePopover?: () => void };
    if (!host.showPopover) return;
    const active = this.shadow.activeElement as HTMLElement | null;
    // Chrome hit testing follows fullscreen DOM ancestry, even for top-layer popovers.
    // Iframe fullscreen is presented by that frame's content script.
    const fullscreen = document.fullscreenElement;
    const parent = fullscreen && !/^(IFRAME|VIDEO|AUDIO)$/.test(fullscreen.tagName) ? fullscreen : document.documentElement;
    if (this.host.parentElement !== parent) {
      const stableParent=parent as Element & {moveBefore?:(node:Node,before:Node|null)=>void};
      if(stableParent.moveBefore && this.host.isConnected) { try{stableParent.moveBefore(this.host,null);}catch{parent.append(this.host);} }
      else parent.append(this.host);
    }
    // Preserve a focused input. Fullscreen restacks are the only time it should need restoring.
    try { host.hidePopover?.(); host.showPopover(); } catch { /* Older browsers use the fixed z-index fallback. */ }
    if (active?.isConnected) active.focus({ preventScroll: true });
  }
  destroy(): void {
    this.controller.abort();
    for (const timer of this.refreshTimers) clearTimeout(timer);
    for (const element of this.shadow.querySelectorAll<HTMLElement>('.hud-surface')) forgetSurface(element);
    this.host.remove();
  }
}
