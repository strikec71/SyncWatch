import browser from '../shared/browser';
import type { StatusSnapshot, ChatEntry } from '../shared/messages';
import { CHAT_TEXT_MAX, CHAT_LOG_MAX } from '../shared/chat';
import { t, getLanguage } from '../shared/i18n';
import { wakeSurface } from './hud-layer';

export function chatEntryKey(entry: ChatEntry): string {
  return JSON.stringify([entry.ts, entry.self, entry.name, entry.text]);
}

/** Merge a delayed snapshot with live messages without replacing newer state. */
export function mergeChatEntries(current: ChatEntry[], incoming: ChatEntry[]): ChatEntry[] {
  const entries = new Map(current.map(entry => [chatEntryKey(entry), entry]));
  for (const entry of incoming) if (entry.text) entries.set(chatEntryKey(entry), entry);
  return [...entries.values()].sort((a, b) => a.ts - b.ts || chatEntryKey(a).localeCompare(chatEntryKey(b))).slice(-CHAT_LOG_MAX);
}

/** Chat owns its focus and shortcuts; message contents never enter HTML. */
export class ChatView {
  private connected = false;
  private fullscreen = false;
  private pending = false;
  private hintKey = '';
  private destroyed = false;
  private composing = false;
  private focusEpoch = 0;
  private previousFocus: HTMLElement | null = null;
  private entries: ChatEntry[] = [];
  private rows = new Map<string, HTMLElement>();
  private announcer: HTMLElement;
  private controller = new AbortController();
  private input: HTMLInputElement;
  private form: HTMLFormElement;
  private surface: HTMLElement;
  private log: HTMLElement;
  private sendButton: HTMLButtonElement;

  constructor(private shadow: ShadowRoot, private hint: (text: string) => void) {
    this.input = shadow.getElementById('chatinput') as HTMLInputElement;
    this.form = shadow.getElementById('chat-form') as HTMLFormElement;
    this.surface = shadow.getElementById('chat-window')!;
    this.log = shadow.getElementById('chatlog')!;
    this.sendButton = shadow.getElementById('chat-send') as HTMLButtonElement;
    this.input.maxLength = CHAT_TEXT_MAX;
    this.input.dir = 'auto';
    this.input.autocomplete = 'off';
    this.log.setAttribute('role', 'log');
    this.log.setAttribute('aria-live', 'off');
    this.log.setAttribute('aria-relevant', 'additions');
    // Announce live messages once; merging history must not replay old messages.
    this.announcer = document.createElement('div');
    this.announcer.className = 'chat-announcer';
    this.announcer.setAttribute('role', 'status');
    this.announcer.setAttribute('aria-live', 'polite');
    this.announcer.setAttribute('aria-atomic', 'true');
    this.surface.append(this.announcer);
    const signal = this.controller.signal;
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.send();
    }, { signal });
    this.surface.addEventListener('pointerenter', () => wakeSurface(this.surface), { signal });
    this.surface.addEventListener('pointermove', () => wakeSurface(this.surface), { signal });
    this.input.addEventListener('focus', () => {
      window.dispatchEvent(new Event('private-chat-focus'));
      this.surface.dataset.composing = 'true';
      wakeSurface(this.surface);
    }, { signal });
    this.input.addEventListener('blur', () => {
      this.composing = false;
      delete this.surface.dataset.composing;
    }, { signal });
    this.input.addEventListener('compositionstart', () => { this.composing = true; }, { signal });
    this.input.addEventListener('compositionend', () => { this.composing = false; }, { signal });
    // Capture before page/player document handlers, including shortcuts in fullscreen.
    window.addEventListener('keydown', this.onKeyDown, { capture: true, signal });
    for (const type of ['keyup', 'keypress']) {
      window.addEventListener(type, (event) => {
        if (event.composedPath().includes(this.input) || this.shadow.activeElement === this.input) event.stopImmediatePropagation();
      }, { capture: true, signal });
    }
    this.setLanguage();
    this.setStatus(null);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const path = event.composedPath();
    if (path.includes(this.input) || this.shadow.activeElement === this.input) {
      event.stopImmediatePropagation();
      if (event.isComposing || this.composing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.finishInput();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) {
          if (!this.input.value.trim()) { this.input.value = ''; this.finishInput(); }
          else void this.send();
        }
      }
      return;
    }
    if (event.key !== 'Enter' || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !this.fullscreen || !this.connected) return;
    // Preserve Enter in page forms, editable elements and all HUD controls.
    if (path.some((target) => target instanceof HTMLElement && (
      target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(target.tagName) ||
      target.getAttribute('role') === 'textbox'
    ))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.openInput();
  };

  openInput(): void {
    if (!this.connected) return;
    const active = this.shadow.activeElement ?? document.activeElement;
    this.previousFocus = active instanceof HTMLElement && active !== this.input ? active : null;
    this.focusEpoch++;
    wakeSurface(this.surface);
    this.input.focus({ preventScroll: true });
  }

  private finishInput(): void {
    this.focusEpoch++;
    this.input.blur();
    window.dispatchEvent(new Event('private-chat-blur'));
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }

  private async send(): Promise<void> {
    const text = this.input.value.trim();
    if (!text || this.pending || !this.connected || this.composing) return;
    this.pending = true;
    this.sendButton.disabled = true;
    this.form.setAttribute('aria-busy', 'true');
    try {
      const response = await browser.runtime.sendMessage({ kind: 'send-chat-message', text }) as { ok?: boolean; error?: string } | undefined;
      if (this.destroyed) return;
      if (!response?.ok) {
        this.showHint(response?.error ?? 'chatSendFailed');
        return;
      }
      this.showHint('');
      // Do not discard text typed while this request was in flight.
      if (this.input.value.trim() === text) {
        this.input.value = '';
        this.finishInput();
      }
    } catch {
      if (!this.destroyed) this.showHint('chatSendFailed');
    } finally {
      this.pending = false;
      this.sendButton.disabled = !this.connected;
      this.form.removeAttribute('aria-busy');
    }
  }

  loadLog(): void {
    void browser.runtime.sendMessage({ kind: 'get-chat-log' }).then((response: unknown) => {
      if (this.destroyed) return;
      const entries = (response as { entries?: ChatEntry[] } | undefined)?.entries;
      if (Array.isArray(entries)) this.mergeRows(entries);
    }).catch(() => { /* Background may be restarting. */ });
  }

  onChat(entry: ChatEntry): void {
    const key = chatEntryKey(entry);
    if (!entry.text || this.rows.has(key)) return;
    this.mergeRows([entry], entry.self);
    if (!this.rows.has(key)) return;
    this.announcer.textContent = `${entry.self ? t('you') : entry.name}: ${entry.text}`;
    if (!entry.self) wakeSurface(this.surface, 10000);
  }

  private mergeRows(incoming: ChatEntry[], forceBottom = false): void {
    const merged = mergeChatEntries(this.entries, incoming);
    if (merged.length === this.entries.length && merged.every((entry, index) => chatEntryKey(entry) === chatEntryKey(this.entries[index]))) return;
    const nearBottom = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 40;
    const logTop = this.log.getBoundingClientRect().top;
    const anchor = [...this.log.children].find(row => row.getBoundingClientRect().bottom > logTop) as HTMLElement | undefined;
    const anchorTop = anchor?.getBoundingClientRect().top;
    const retained = new Set(merged.map(chatEntryKey));
    for (const [key, row] of this.rows) {
      if (!retained.has(key)) { row.remove(); this.rows.delete(key); }
    }
    for (const [index, entry] of merged.entries()) {
      const key = chatEntryKey(entry);
      let row = this.rows.get(key);
      if (!row) { row = this.createRow(entry); this.rows.set(key, row); }
      const atIndex = this.log.children[index] ?? null;
      if (atIndex !== row) this.log.insertBefore(row, atIndex);
    }
    this.entries = merged;
    if (nearBottom || forceBottom) this.log.scrollTop = this.log.scrollHeight;
    else if (anchor?.isConnected && anchorTop !== undefined) {
      this.log.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    }
  }

  private createRow(entry: ChatEntry): HTMLElement {
    const row = document.createElement('div');
    row.className = `chat-row${entry.self ? ' self' : ''}`;
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.dataset.self = String(entry.self);
    name.dir = 'auto';
    name.textContent = entry.self ? t('you') : entry.name;
    const time = document.createElement('time');
    time.dateTime = new Date(entry.ts).toISOString();
    time.textContent = new Date(entry.ts).toLocaleTimeString(getLanguage(), { hour: '2-digit', minute: '2-digit' });
    const content = document.createElement('p');
    content.dir = 'auto';
    content.textContent = entry.text;
    row.append(name, time, content);
    return row;
  }

  setStatus(status: StatusSnapshot | null): void {
    this.connected = !!status?.connected;
    this.input.disabled = !this.connected;
    this.sendButton.disabled = !this.connected || this.pending;
    this.input.placeholder = t(this.connected ? 'chatPlaceholder' : 'chatDisconnected');
    if (!this.connected) this.finishInput();
  }

  setFullscreen(fullscreen: boolean): void {
    this.fullscreen = fullscreen;
  }

  private showHint(key: string): void { this.hintKey = key; this.hint(key ? t(key) : ''); }

  setLanguage(): void {
    if (this.hintKey) this.hint(t(this.hintKey));
    this.input.setAttribute('aria-label', t('chat'));
    this.input.placeholder = t(this.connected ? 'chatPlaceholder' : 'chatDisconnected');
    this.sendButton.setAttribute('aria-label', t('send'));
    this.sendButton.title = t('send');
    for (const time of this.log.querySelectorAll<HTMLTimeElement>('time')) time.textContent = new Date(time.dateTime).toLocaleTimeString(getLanguage(), { hour: '2-digit', minute: '2-digit' });
    for (const name of this.log.querySelectorAll<HTMLElement>('[data-self="true"]')) name.textContent = t('you');
  }

  destroy(): void {
    this.destroyed = true;
    this.controller.abort();
    this.finishInput();
    this.rows.clear();
    this.entries = [];
    this.announcer.remove();
  }
}

export const CHAT_STYLES = `
.chat-announcer { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
#chatlog { max-height: 180px; min-height: 48px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.chat-row { padding: 7px 0; overflow-wrap: anywhere; }
.chat-name { font-size: 12px; font-weight: 650; color: #fff; }
.chat-row time { font-size: 10px; color: rgba(255,255,255,.6); margin-inline-start: 8px; }
.chat-row p { margin: 3px 0 0; color: rgba(255,255,255,.9); font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
#chat-form { display: flex; gap: 6px; margin-top: 10px; }
#chatinput { flex: 1; min-width: 0; }
#chat-window[data-composing="true"] { opacity: 1; pointer-events: auto; }
`;
