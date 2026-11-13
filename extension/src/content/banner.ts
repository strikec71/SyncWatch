import type { BannerMsg } from '../shared/messages';
import { t } from '../shared/i18n';
import { icon } from './hud-icons';

/** Playback status is a child of the same top layer as the controls, never behind fullscreen. */
export class StatusBanner {
  private last: BannerMsg | null = null;
  private timer: number | null = null;
  private box: HTMLElement;
  constructor(private shadow: ShadowRoot) { this.box = shadow.getElementById('pause-status')!; }
  apply(msg: BannerMsg): void {
    const changed = this.last?.state !== msg.state || this.last?.name !== msg.name;
    this.last = msg;
    this.box.hidden = msg.state === 'none';
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (msg.state === 'none') return;
    this.render();
    if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.23,1,.32,1)' });
    }
    if (msg.state === 'peer-ad') this.timer = window.setInterval(() => this.render(), 1000);
  }
  setLanguage(): void { this.render(); }
  private render(): void {
    if (!this.last || this.last.state === 'none') return;
    const { state, name, since } = this.last;
    this.shadow.getElementById('pause-symbol')!.innerHTML = icon(state === 'peer-paused' ? 'pause' : 'sync', 'status-icon');
    this.shadow.getElementById('pause-text')!.textContent = t(state === 'peer-paused' ? 'paused' : state === 'peer-buffer' ? 'buffering' : 'advertising', { name });
    const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
    this.shadow.getElementById('pause-detail')!.textContent = state === 'peer-ad' ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
  }
  destroy(): void { if (this.timer) clearInterval(this.timer); this.box.hidden = true; }
}
