import type { ChatEntry } from '../shared/messages';

const MAX_CAPTIONS = 3;
const FADE_MS = 250;

/** Reading time grows with message length, bounded so bursts cannot linger forever. */
export function captionLifetime(text: string): number {
  return Math.min(14000, Math.max(4000, 1800 + Array.from(text).length * 65));
}

/** Text-only captions share the HUD layer, including its fullscreen lifecycle. */
export class CaptionView {
  private stack: HTMLElement;
  private timers = new Map<HTMLElement, number[]>();

  constructor(shadow: ShadowRoot) {
    this.stack = shadow.getElementById('captions')!;
    // The persistent chat log provides the accessible announcement once.
    this.stack.setAttribute('aria-hidden', 'true');
  }

  push(entry: ChatEntry): void {
    if (entry.self || !entry.text) return;
    const caption = document.createElement('div');
    caption.className = 'chat-caption';
    caption.dir = 'auto';
    const name = document.createElement('span');
    name.className = 'caption-name';
    name.dir = 'auto';
    name.textContent = `${entry.name}: `;
    caption.append(name, document.createTextNode(entry.text));
    this.stack.append(caption);
    while (this.stack.childElementCount > MAX_CAPTIONS) this.remove(this.stack.firstElementChild as HTMLElement);
    const fade = window.setTimeout(() => {
      caption.classList.add('leaving');
      const remove = window.setTimeout(() => this.remove(caption), FADE_MS);
      this.timers.get(caption)?.push(remove);
    }, captionLifetime(entry.text));
    this.timers.set(caption, [fade]);
  }

  private remove(caption: HTMLElement): void {
    for (const timer of this.timers.get(caption) ?? []) window.clearTimeout(timer);
    this.timers.delete(caption);
    caption.remove();
  }

  destroy(): void {
    for (const caption of this.timers.keys()) this.remove(caption);
  }
}

export const CAPTION_STYLES = `
#captions { display: flex; flex-direction: column; align-items: center; gap: 10px; pointer-events: none; }
.chat-caption { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; color: #fff; background: transparent; border: 0; box-shadow: none; padding: 0; max-width: 100%; overflow-wrap: anywhere; white-space: pre-wrap; font-size: clamp(20px, 2.3vw, 34px); font-weight: 500; line-height: 1.35; text-align: center; text-shadow: 0 1px 3px #000, 0 0 2px #000; opacity: 1; transition: opacity 250ms cubic-bezier(.23,1,.32,1); }
.caption-name { font-weight: 650; }
.chat-caption.leaving { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .chat-caption { transition-duration: 150ms; } }
`;
