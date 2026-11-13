import { isNativeFullscreenPromotion } from './native-fullscreen';

/** Hand presentation down the actual fullscreen iframe chain, including cross-origin players.
 * Only the immediate parent may request presentation. Runtime messaging remains extension-only. */
export class FramePresenter {
  private inherited = false;
  private forwarded: HTMLIFrameElement | null = null;
  private active = false;
  private releaseTimer: number | null = null;
  constructor(private present: (active: boolean) => void) {
    window.addEventListener('message', this.onMessage);
    document.addEventListener('fullscreenchange', this.sync);
    document.addEventListener('webkitfullscreenchange', this.sync);
    this.sync();
    if (window !== window.top) window.parent.postMessage({channel:"syncwatch-fullscreen-presenter-ready"}, "*");
  }
  private onMessage = (event: MessageEvent): void => {
    if (event.data?.channel === 'syncwatch-fullscreen-presenter-ready' && this.forwarded?.contentWindow === event.source) { this.forward(this.forwarded, true); return; }
    if (window === window.top || event.source !== window.parent || event.data?.channel !== 'syncwatch-fullscreen-presenter') return;
    if (typeof event.data.active !== 'boolean') return;
    this.inherited = event.data.active;
    this.sync();
  };
  private forward(frame: HTMLIFrameElement, active: boolean): void {
    frame.contentWindow?.postMessage({channel:'syncwatch-fullscreen-presenter',active}, '*');
  }
  private sync = (): void => {
    const target = document.fullscreenElement || (document as Document & {webkitFullscreenElement?:Element}).webkitFullscreenElement;
    const enabled = window === window.top ? !!target : this.inherited;
    const next = enabled && target instanceof HTMLIFrameElement ? target : null;
    if (this.forwarded && this.forwarded !== next) this.forward(this.forwarded, false);
    this.forwarded = next;
    if (next) this.forward(next, true);
    const active = window !== window.top && enabled && !next;
    // A native-video gesture may exit then re-enter fullscreen on its container.
    // Keep the current composer alive across that short browser transition.
    if (!active && this.active) {
      if (!this.releaseTimer) this.releaseTimer=window.setTimeout(()=>{
        this.releaseTimer=null;
        if (isNativeFullscreenPromotion()) { this.sync(); return; }
        this.active=false; this.present(false);
      },150);
      return;
    }
    if (active && this.releaseTimer) { clearTimeout(this.releaseTimer); this.releaseTimer=null; }
    if (active !== this.active) { this.active = active; this.present(active); }
  };
}
