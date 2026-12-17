import { t, translateNotice } from '../shared/i18n';
import { icon } from './hud-icons';

interface ToastEntry {
  element: HTMLElement; progress: Animation; timer: number; remaining: number; started: number; text: string;
  deadline?: number;
}
interface ToastAction { label: string; run: () => void; until: number; }
/** One notification area with synchronized reading time, progress and a gentle exit. */
export class ToastCenter {
  private entries = new Map<HTMLElement, ToastEntry>();
  private controller = new AbortController();
  constructor(private shadow: ShadowRoot) {
    document.addEventListener('visibilitychange', () => {
      for (const entry of this.entries.values()) {
        if (entry.deadline !== undefined) this.updateDeadline(entry);
        else if (document.hidden) this.pause(entry);
        else this.resume(entry);
      }
    }, { signal: this.controller.signal });
  }
  show(text: string, error = false, copyValue?: string, action?: ToastAction): void {
    const box = this.shadow.getElementById('toasts')!;
    const previousAction = action ? this.actionEntry() : undefined;
    const previousFocus = previousAction?.element.contains(this.shadow.activeElement) ? this.shadow.activeElement : null;
    const focusClose = previousFocus?.classList.contains('icon-button');
    const duration = action ? action.until - Date.now() : copyValue ? 18000 : Math.min(10000, Math.max(error ? 6500 : 4200, text.length * 55));
    if (duration <= 0) {
      this.dismissAction();
      return;
    }
    if (!action && [...this.entries.values()].some(entry => entry.deadline === undefined && entry.text === text)) return;
    const el = document.createElement('div');
    el.className = 'toast'; el.dataset.error = String(error);
    el.setAttribute('role', error ? 'alert' : 'status');
    const content = document.createElement('div');
    content.className = 'toast-text'; content.textContent = translateNotice(text);
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'icon-button'; close.innerHTML = icon('close');
    close.setAttribute('aria-label', t('dismiss'));
    const bar = document.createElement('div'); bar.className = 'toast-progress'; bar.setAttribute('aria-hidden', 'true');
    el.append(content, close, bar);
    if (copyValue) {
      const field = document.createElement('input'); field.className = 'copy-link'; field.readOnly = true;
      field.value = copyValue; field.setAttribute('aria-label', t('invite'));
      field.addEventListener('focus', () => field.select()); el.append(field);
    }
    const actionButton = action ? document.createElement('button') : undefined;
    if (action && actionButton) {
      actionButton.type = 'button';
      actionButton.className = 'btn quiet';
      actionButton.textContent = action.label;
      el.append(actionButton);
    }
    box.append(el);
    const progress = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration, easing: 'linear', fill: 'forwards' });
    progress.pause();
    const entry: ToastEntry = { element: el, progress, timer: 0, remaining: duration, started: 0, text, deadline: action?.until };
    this.entries.set(el, entry);
    close.addEventListener('click', () => this.remove(entry));
    if (action && actionButton) {
      actionButton.addEventListener('click', () => {
        if (!this.entries.has(el)) return;
        this.remove(entry);
        if (Date.now() < action.until) action.run();
      });
      if (previousAction) this.remove(previousAction, true);
      this.updateDeadline(entry);
      if (previousFocus && this.entries.has(el)) (focusClose ? close : actionButton).focus({ preventScroll: true });
    } else {
      el.addEventListener('pointerenter', () => this.pause(entry));
      el.addEventListener('pointerleave', () => { if (!el.contains(this.shadow.activeElement)) this.resume(entry); });
      el.addEventListener('focusin', () => this.pause(entry));
      el.addEventListener('focusout', () => { if (!el.matches(':hover')) this.resume(entry); });
      this.resume(entry);
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.23,1,.32,1)' });
    while (this.entries.size > 3) this.remove(this.entries.values().next().value!, true);
  }
  private actionEntry(): ToastEntry | undefined {
    return [...this.entries.values()].find(entry => entry.deadline !== undefined);
  }
  dismissAction(): void {
    const entry = this.actionEntry();
    if (entry) this.remove(entry);
  }
  private updateDeadline(entry: ToastEntry): void {
    if (entry.deadline === undefined || !this.entries.has(entry.element)) return;
    const remaining = entry.deadline - Date.now();
    clearTimeout(entry.timer);
    if (remaining <= 0) {
      entry.progress.currentTime = entry.remaining;
      this.remove(entry);
      return;
    }
    entry.progress.currentTime = Math.max(0, entry.remaining - remaining);
    entry.progress.play();
    entry.timer = window.setTimeout(() => this.updateDeadline(entry), remaining);
  }
  private pause(entry: ToastEntry): void {
    entry.progress.pause();
    if (!entry.timer) return;
    clearTimeout(entry.timer); entry.timer = 0;
    entry.remaining = Math.max(0, entry.remaining - (performance.now() - entry.started)); entry.progress.pause();
  }
  private resume(entry: ToastEntry): void {
    if (entry.timer || !this.entries.has(entry.element) || document.hidden || entry.element.matches(':hover') || entry.element.contains(this.shadow.activeElement)) return;
    entry.started = performance.now(); entry.progress.play();
    entry.timer = window.setTimeout(() => this.remove(entry), entry.remaining);
  }
  private remove(entry: ToastEntry, immediate = false): void {
    if (!this.entries.has(entry.element)) return;
    this.entries.delete(entry.element); clearTimeout(entry.timer);
    if (immediate) {
      entry.progress.cancel();
      entry.element.remove();
      return;
    }
    entry.progress.pause();
    entry.element.inert = true;
    entry.element.classList.add('leaving');
    window.setTimeout(() => {
      entry.progress.cancel();
      entry.element.remove();
    }, 220);
  }
  destroy(): void { this.controller.abort(); for (const entry of [...this.entries.values()]) this.remove(entry, true); }
}
