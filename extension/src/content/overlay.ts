import { trustedHudEvent } from './trusted-events';
import { normalizeRelayUrl, normalizeNavigationUrl } from '../shared/security';
import type { InviteCandidate } from './invite';
import browser from '../shared/browser';
import { loadSettings, saveSettings, ensureDeviceName } from '../shared/settings';
import type { Settings } from '../shared/settings';
import type { StatusSnapshot, RuntimeMessage, BannerMsg } from '../shared/messages';
import { countLivePeers } from '../shared/protocol';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../shared/room-code';
import { t, setLanguage, getLanguage, translateNotice, normalizeLanguage, languageDirection, isolateText } from '../shared/i18n';
import { TEMPLATE } from './overlay-template';
import { installNativeFullscreenInteraction } from './native-fullscreen';
import { HudLayer, wakeSurface } from './hud-layer';
import { ToastCenter } from './hud-toasts';
import { StatusBanner } from './banner';
import { OverlayChat } from './overlay-chat';
import { ChatBubbles } from './chat-bubbles';
import { icon } from './hud-icons';
import { decideRowControls } from './overlay-roster';

const ERROR_KEYS: Record<string, string> = { ROOM_INVALID: 'codeInvalid', SERVER_REQUIRED: 'serverRequired', SERVER_INVALID: 'serverInvalid', CONNECT_FAILED: 'error', CONNECTION_LOST: 'connectionLost', ROOM_FULL: 'roomFull', RELAY_NOT_APPROVED:'relayNotApproved', INVALID_MESSAGE:'error', REMOVED_BY_HOST:'removedByHost', CONNECT_CANCELLED: 'disconnected' };

/** Owns one HUD tree. The same elements compose a window or detach into the fullscreen HUD. */
export class Overlay {
  constructor(private options: {fullscreen?:boolean;pageUrl?:string} = {}) {}
  private videoAvailable = true;
  setVideoAvailable(available: boolean): void {
    if (this.videoAvailable === available) return;
    this.videoAvailable = available;
    this.renderPlayerHealth();
  }
  private suspended = false;
  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (this.layer) { this.layer.host.style.visibility = suspended ? 'hidden' : ''; this.layer.host.inert = suspended; if (!suspended) { this.layer.restack(); this.broadcastShortcut(true); } }
  }
  private layer: HudLayer | null = null;
  private nativeCleanup: (()=>void) | null = null;
  private shadow: ShadowRoot | null = null;
  private chat: OverlayChat | null = null;
  private captions: ChatBubbles | null = null;
  private banner: StatusBanner | null = null;
  private toasts: ToastCenter | null = null;
  private controller: AbortController | null = null;
  private poll: number | null = null;
  private last: StatusSnapshot | null = null;
  private rosterKey = '';
  private requests = new Set<number>();
  private wanted = false;
  private lastConnect = 0;
  private connecting = false;
  private saving = false;
  private pendingInvite: InviteCandidate | null = null;
  private activeServer = '';
  private roomErrorKey = '';
  private destroyed = false;
  private settings: Settings | null = null;
  private fullscreen = false;
  private operation = 0;
  private shortcutAvailable = false;
  private position = { x: 0, y: 0 };
  private onStorage: Parameters<typeof browser.storage.onChanged.addListener>[0] | null = null;
  private onMessage = (msg: RuntimeMessage): void => {
    if (!this.shadow) return;
    switch (msg.kind) {
      case 'status':
        if (msg.connectionState === 'error' || msg.connected) this.connecting = false;
        this.render(msg); break;
      case 'event': this.toasts?.show(msg.text); break;
      case 'banner': this.banner?.apply(msg); break;
      case 'chat': this.chat?.onChat(msg.entry); this.captions?.push(msg.entry); break;
      case 'chat-input-request': if (this.fullscreen) this.chat?.openInput(); break;
      case 'control-request':
        this.requests.add(msg.from); this.rosterKey = ''; this.renderRoster();
        this.toasts?.show(`${isolateText(msg.name || t('participant'))} — ${t('requested')}`); wakeSurface(this.$('people-window')); break;
    }
  };
  private $(id: string): HTMLElement { return this.shadow!.getElementById(id)!; }
  private field(id: string): HTMLInputElement { return this.$(id) as HTMLInputElement; }

  async mount(): Promise<void> {
    if (this.layer) return;
    this.destroyed = false;
    const [settings, name] = await Promise.all([loadSettings(), ensureDeviceName()]);
    if (this.destroyed) return;
    this.settings = settings;
    setLanguage(settings.language);
    this.layer = new HudLayer(TEMPLATE, fullscreen => this.setFullscreen(this.options.fullscreen || fullscreen));
    this.shadow = this.layer.shadow;
    for(const type of ['click','submit','change','input','keydown','pointerdown'])this.shadow.addEventListener(type,event=>{
      if(!trustedHudEvent(event)){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    this.field('room').value = settings.room;
    this.field('server').value = settings.serverUrl;
    this.field('device-name').value = name;
    this.field('drift').value = String(settings.driftThreshold);
    this.field('auto').checked = settings.autoConnect;
    this.activeServer = settings.serverUrl;
    this.toasts = new ToastCenter(this.shadow);
    this.banner = new StatusBanner(this.shadow);
    this.chat = new OverlayChat(this.shadow, text => this.toasts?.show(text, true));
    this.captions = new ChatBubbles(this.shadow);
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.$('copy-diagnostics').addEventListener('click',()=>{
      void browser.runtime.sendMessage({kind:'get-diagnostics'}).then(report=>navigator.clipboard.writeText(JSON.stringify(report,null,2))).then(()=>this.toasts?.show(t('diagnosticsCopied'))).catch(()=>this.toasts?.show(t('copyFailed'),true));
    },{signal});
    this.$('create').addEventListener('click', () => {
      this.field('room').value = generateRoomCode();
      void this.join();
    }, { signal });
    this.$('connect').addEventListener('click', () => void this.join(), { signal });
    this.field('room').addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); void this.join(); }
    }, { signal });
    this.field('room').addEventListener('input', () => this.showError(''), { signal });
    this.$('disconnect').addEventListener('click', () => {
      this.operation++;
      this.wanted = false; this.connecting = false;
      void browser.runtime.sendMessage({ kind: 'disconnect' }).then(() => this.refresh()).catch(() => this.showError('error'));
    }, { signal });
    this.$('invite').addEventListener('click', () => void this.invite(), { signal });
    this.$('mode').addEventListener('click', () => {
      void browser.runtime.sendMessage({ kind: 'set-mode', detached: !this.last?.detached }).then(() => this.refresh()).catch(() => {});
    }, { signal });
    this.$('settings-toggle').addEventListener('click', () => this.openSettings(this.$('settings-form').hidden), { signal });
    this.$('minimize').addEventListener('click', () => {
      const minimized = this.$('hud').dataset.minimized !== 'true';
      this.$('hud').dataset.minimized = String(minimized);
      this.$('minimize').setAttribute('aria-expanded', String(!minimized));
      this.$('minimize').dataset.title = minimized ? 'showPanel' : 'hidePanel';
      this.$('minimize').title = t(minimized ? 'showPanel' : 'hidePanel');
      this.$('minimize').setAttribute('aria-label', t(minimized ? 'showPanel' : 'hidePanel'));
      this.$('minimize').innerHTML = icon(minimized ? 'plus' : 'minus');
      const rect = this.$('shell').getBoundingClientRect();
      this.position.x += Math.max(8-rect.left, Math.min(0, innerWidth-rect.right-8));
      this.position.y += Math.max(8-rect.top, Math.min(0, innerHeight-rect.bottom-8));
      this.$('shell').style.translate = `${this.position.x}px ${this.position.y}px`;
    }, { signal });
    this.$('settings-form').addEventListener('submit', event => { event.preventDefault(); void this.save(); }, { signal });
    this.$('language').addEventListener('change', () => {
      const language = normalizeLanguage((this.$('language') as HTMLSelectElement).value);
      setLanguage(language); this.localize(); void saveSettings({ language });
    }, { signal });
    for (const el of this.shadow.querySelectorAll<HTMLElement>('.hud-surface')) {
      el.addEventListener('pointerenter', () => wakeSurface(el), { signal });
      el.addEventListener('pointermove', () => wakeSurface(el), { signal });
      el.addEventListener('focusin', () => wakeSurface(el), { signal });
    }
    this.enableDrag(signal);
    this.onStorage = (changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      const next = changes.settings.newValue as Settings | undefined;
      if (!next) return;
      this.settings = next;
      if (next.language !== getLanguage()) { setLanguage(next.language); this.localize(); }
      // An active tab's room and relay belong to that session, not to another tab's defaults.
      if (!this.last?.connected && !this.wanted) {
        this.syncField('server', next.serverUrl); this.activeServer = next.serverUrl;
      }
      this.syncField('device-name', next.deviceName); this.syncField('drift', next.driftThreshold);
      if (this.shadow?.activeElement !== this.field('auto')) this.field('auto').checked = next.autoConnect;
    };
    browser.storage.onChanged.addListener(this.onStorage);
    browser.runtime.onMessage.addListener(this.onMessage);
    this.localize();
    this.layer.mount();
    this.nativeCleanup = installNativeFullscreenInteraction(this.shadow, () => this.layer?.restack(),()=>this.chat?.openInput());
    this.chat.loadLog();
    void this.refresh();
    this.poll = window.setInterval(() => void this.refresh(), 2000);
  }
  private syncField(id: string, value: string | number): void {
    if (this.shadow?.activeElement !== this.field(id)) this.field(id).value = String(value);
  }
  private localize(): void {
    if (!this.shadow) return;
    this.$('hud').lang = getLanguage();
    this.$('hud').dir = languageDirection(getLanguage());
    this.$('toasts').setAttribute('aria-label', t('notifications'));
    for (const frame of this.shadow.querySelectorAll<HTMLIFrameElement>('iframe')) frame.title = t(frame.closest('#private-chat') ? 'privateChat' : 'privateMessages');
    for (const el of this.shadow.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n!);
    for (const el of this.shadow.querySelectorAll<HTMLInputElement>('[data-placeholder]')) el.placeholder = t(el.dataset.placeholder!);
    for (const el of this.shadow.querySelectorAll<HTMLElement>('[data-title]')) { el.title = t(el.dataset.title!); el.setAttribute('aria-label', t(el.dataset.title!)); }
    for (const [id, key] of [['language','language'], ['controls','controls'], ['people-window','participants'], ['chat-window','chat']]) this.$(id).setAttribute('aria-label', t(key));
    (this.$('language') as HTMLSelectElement).value = getLanguage();
    this.showError(this.roomErrorKey);
    this.rosterKey = ''; this.render(this.last); this.chat?.setLanguage(); this.banner?.setLanguage();
  }
  private openSettings(open: boolean): void {
    if (!open) this.pendingInvite = null;
    const action = this.$('settings-save').querySelector<HTMLElement>('[data-i18n]');
    if (action) {
      action.dataset.i18n = this.pendingInvite ? 'connect' : 'save';
      action.textContent = t(action.dataset.i18n);
    }
    this.$('settings-form').hidden = !open;
    this.$('settings-toggle').setAttribute('aria-expanded', String(open));
    wakeSurface(this.$('controls'));
  }
  private showError(key: string): void {
    this.roomErrorKey = key;
    const text = key ? t(key) : '';
    this.$('room-error').textContent = text; this.$('room-error').hidden = !text;
    this.field('room').setAttribute('aria-invalid', String(!!text));
  }
  private requestSettings(candidate?:InviteCandidate):void {
    if (candidate) {
      this.pendingInvite = candidate;
      this.field('room').value = candidate.room;
      if (candidate.serverUrl) this.field('server').value = candidate.serverUrl;
    }
    this.openSettings(true);
  }
  offerInvite(candidate:InviteCandidate):void {this.requestSettings(candidate);}
  private async save():Promise<void>{
    if (this.saving) return;
    const serverUrl = normalizeRelayUrl(this.field('server').value);
    const deviceName = this.field('device-name').value.trim();
    const driftThreshold = Number(this.field('drift').value);
    if (!serverUrl || !deviceName || !Number.isFinite(driftThreshold) || driftThreshold < .1 || driftThreshold > 10) {
      this.toasts?.show(t('settingsInvalid'), true); return;
    }
    const acceptedInvite = this.pendingInvite;
    const acceptedRoom = normalizeRoomCode(this.field('room').value);
    if (acceptedInvite && !isValidRoomCode(acceptedRoom)) {
      this.showError('codeInvalid'); return;
    }
    this.saving = true;
    (this.$('settings-save') as HTMLButtonElement).disabled = true;
    try {
      const previous = await loadSettings();
      await saveSettings({serverUrl, deviceName, driftThreshold, autoConnect:this.field('auto').checked,
        trustedRelayUrls:[...new Set([...previous.trustedRelayUrls, serverUrl])].slice(-32)});
      this.activeServer = serverUrl;
      if (this.destroyed) return;
      this.pendingInvite = null;
      this.openSettings(false);
      this.toasts?.show(t('settingsDone'));
      if (acceptedInvite) {
        // Saving the explicit invitation proposal is its acceptance, not a separate setup step.
        this.operation++;
        this.wanted = false; this.connecting = false;
        if (this.last?.connected || this.last?.connectionState === 'connecting' || this.last?.connectionState === 'reconnecting') {
          await browser.runtime.sendMessage({ kind: 'disconnect' });
          await this.refresh();
        }
        if (!this.destroyed) {
          this.field('room').value = acceptedRoom;
          this.field('server').value = serverUrl;
          await this.join();
        }
      }
    } catch { this.toasts?.show(t('error'), true); }
    finally {
      this.saving = false;
      if (!this.destroyed) (this.$('settings-save') as HTMLButtonElement).disabled = false;
    }
  }
  private async join(): Promise<void> {
    if (this.connecting || this.last?.connected) return;
    const room = normalizeRoomCode(this.field('room').value);
    const serverUrl = this.field('server').value.trim().replace(/\/+$/, '');
    if (!isValidRoomCode(room)) { this.showError(room ? 'codeInvalid' : 'codeRequired'); this.field('room').focus(); return; }
    if (!validServer(serverUrl)) {
      this.requestSettings(); this.showError(serverUrl ? 'serverInvalid' : 'serverRequired'); return;
    }
    const operation = ++this.operation;
    this.connecting = true; this.wanted = true; this.lastConnect = Date.now(); this.activeServer = serverUrl;
    this.showError(''); this.render(this.last);
    try {
      await saveSettings({ room });
      if (this.destroyed || operation !== this.operation) return;
      const response = await browser.runtime.sendMessage({ kind: 'connect', room, serverUrl }) as { ok?: boolean; error?: string } | undefined;
      if (this.destroyed || operation !== this.operation) return;
      if (!response?.ok) {
        this.wanted = false; this.connecting = false; this.showError(ERROR_KEYS[response?.error ?? ''] ?? 'error'); this.render(this.last);
      } else await this.refresh();
    } catch {
      if (this.destroyed || operation !== this.operation) return;
      this.connecting = false; this.wanted = false; this.showError('error'); this.render(this.last);
    }
  }
  private undoDeadline(status: StatusSnapshot | null): number {
    if (!status?.connected || status.detached || status.protocolVersion !== 2) return 0;
    if (countLivePeers(status.peers) > 2 && !status.amController) return 0;
    return status.undoUntil ?? 0;
  }
  private async undoSeek():Promise<void>{
    if (this.undoDeadline(this.last) <= Date.now()) return;
    const response=await browser.runtime.sendMessage({kind:'undo-seek'}).catch(()=>null) as {ok?:boolean}|null;
    if(!response?.ok)this.toasts?.show(t('commandUnavailable'),true);
  }
  private async invite(): Promise<void> {
    if (!this.last?.connected || !this.activeServer) return;
    const link = `${safeInvitePage(this.options.pageUrl || location.href)}#syncwatch=${encodeURIComponent(this.last.room)}&s=${encodeURIComponent(this.activeServer)}`;
    try { await navigator.clipboard.writeText(link); this.toasts?.show(t('copied')); }
    catch { this.toasts?.show(t('copyFailed'), false, link); }
  }
  private async refresh(): Promise<void> {
    const status = await browser.runtime.sendMessage({ kind: 'get-status' }).catch(() => null) as StatusSnapshot | null;
    if (this.destroyed || !this.shadow) return;
    this.render(status);
    if (this.wanted && !status?.connected && status?.connectionState === 'disconnected' && this.field('auto').checked && Date.now() - this.lastConnect > 5000) {
      this.connecting = false; void this.join();
    }
  }
  private render(status: StatusSnapshot | null): void {
    if (!this.shadow) return;
    const wasConnected = this.last?.connected;
    const previous = this.last;
    this.last = status;
    if (status?.connected) this.connecting = false;
    const connected = !!status?.connected;
    if (connected && status?.serverUrl) this.activeServer = status.serverUrl;
    const state = this.connecting && !connected && status?.connectionState !== 'reconnecting' ? 'connecting' : status?.connectionState ?? 'disconnected';
    this.$('room-state').dataset.state = state;
    const title = t(state);
    if (this.$('status-title').textContent !== title) this.$('status-title').textContent = title;
    this.$('status-detail').textContent = connected ? (status?.peerPresent ? t(status.detached ? 'solo' : 'sync') : t('waiting')) : status?.error ? t(ERROR_KEYS[status.error] ?? status.error) : '';
    this.renderPlayerHealth();
    const wait = status?.wait;
    const waitStatus = this.$('wait-status');
    waitStatus.hidden = !wait;
    const countdown = wait ? t('roomWaiting', {
      count: wait.count,
      seconds: Math.max(0, Math.ceil((wait.deadline - Date.now()) / 1000)),
    }) : '';
    if (waitStatus.textContent !== countdown) waitStatus.textContent = countdown;
    const waitAnnouncement = this.$('wait-announcement');
    if (wait) {
      const waiting = t('waiting');
      if (waitAnnouncement.textContent !== waiting) waitAnnouncement.textContent = waiting;
    } else if (previous?.wait || !connected) {
      const roomStatus = connected ? t(status.peerPresent ? (status.detached ? 'solo' : 'sync') : 'connected') : '';
      if (waitAnnouncement.textContent !== roomStatus) waitAnnouncement.textContent = roomStatus;
    }
    const undoUntil = this.undoDeadline(status);
    const sameRoom = previous?.room === status?.room && previous?.serverUrl === status?.serverUrl
      && previous?.chatSessionId === status?.chatSessionId;
    if (!sameRoom || undoUntil <= Date.now()) this.toasts?.dismissAction();
    if (undoUntil > Date.now() && (!sameRoom || undoUntil !== this.undoDeadline(previous))) {
      this.toasts?.show(t('seekChanged'), false, undefined, { label: t('undoSeek'), until: undoUntil, run: () => void this.undoSeek() });
    }
    this.$('connect').hidden = connected;
    this.$('create').hidden = connected;
    this.$('disconnect').hidden = !connected && !['connecting','reconnecting'].includes(state);
    (this.$('connect') as HTMLButtonElement).disabled = this.connecting || state === 'connecting' || state === 'reconnecting';
    (this.$('create') as HTMLButtonElement).disabled = this.connecting || state === 'connecting' || state === 'reconnecting';
    (this.$('invite') as HTMLButtonElement).disabled = !connected;
    this.field('room').disabled = connected;
    if (connected) this.field('room').value = status!.room;
    this.$('mode').hidden = !connected || (status?.peers.length ?? 0) < 2;
    this.$('mode').dataset.solo = String(!!status?.detached);
    this.$('mode-label').textContent = t(status?.detached ? 'returnSync' : 'watchSolo');
    this.chat?.setStatus(status);
    this.broadcastShortcut();
    this.renderRoster();
    if (connected && !wasConnected) wakeSurface(this.$('controls'));
  }
  private renderPlayerHealth(): void {
    if (!this.shadow) return;
    const health = this.videoAvailable ? this.last?.playerHealth : undefined;
    const healthKey=health?{searching:'playerSearching',loading:'playerLoading',ready:'playerReady',buffering:'playerBuffering',autoplay:'playbackPermission',unsupported:'playerUnsupported'}[health.state]:'playerSearching';
    const playerStatus = this.$('player-status');
    const healthText = t(healthKey);
    if (playerStatus.textContent !== healthText) playerStatus.textContent = healthText;
    const capabilities = this.$('player-capabilities');
    const capabilitiesText=health?[health.adapter,health.capabilities.seek?t('capSeek'):t('capNoSeek'),health.capabilities.rate?t('capRate'):t('capNoRate'),health.capabilities.selection?t('capSelection'):''].filter(Boolean).join(' · '):t('playerSearching');
    if (capabilities.textContent !== capabilitiesText) capabilities.textContent = capabilitiesText;
  }
  private renderRoster(): void {
    if (!this.shadow) return;
    const peers = this.last?.connected ? this.last.peers : [];
    for (const id of this.requests) { if (!peers.some(peer => peer.id === id && !peer.hasControl)) this.requests.delete(id); }
    const key = JSON.stringify([getLanguage(), peers, this.last?.self, this.last?.amHost, [...this.requests]]);
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    this.$('peer-count').textContent = String(peers.length);
    const box = this.$('roster');
    const focused = this.shadow.activeElement as HTMLElement | null;
    const focusedPeer = focused?.dataset.peer;
    box.replaceChildren();
    if (!peers.length) { const empty = document.createElement('p'); empty.className = 'empty-people'; empty.textContent = t('noParticipants'); box.append(empty); return; }
    for (const peer of peers) {
      const control = decideRowControls(this.last!, peer.id);
      const row = document.createElement('div'); row.className = 'participant'; row.dataset.solo = String(peer.detached||peer.reconnecting);
      const dot = document.createElement('span'); dot.className = 'peer-status'; dot.setAttribute('aria-hidden','true');
      const name = document.createElement('span'); name.className = 'peer-name'; name.dir = 'auto'; name.textContent = peer.name || t('participant'); name.title = peer.name || t('participant');
      row.append(dot, name);
      if (peer.isHost) { const crown = document.createElement('span'); crown.innerHTML = icon('crown','peer-crown'); crown.title = t('host'); crown.setAttribute('aria-label',t('host')); row.append(crown); }
      else if (peer.hasControl) { const role = document.createElement('span'); role.innerHTML = icon('play','peer-crown'); role.title = t('controller'); role.setAttribute('aria-label',t('controller')); row.append(role); }
      if (peer.id === this.last?.self) { const you = document.createElement('span'); you.className='peer-you'; you.textContent=t('you'); row.append(you); }
      const mode = document.createElement('span'); mode.className='peer-mode'; mode.textContent=t(peer.reconnecting?'reconnecting':peer.detached?'solo':'sync'); row.append(mode);
      if (control.showGrant || control.showRequest) {
        const button = document.createElement('button'); button.type='button'; button.className='btn peer-action'; button.dataset.peer=String(peer.id);
        button.textContent=t(control.showRequest?'request':control.grantActive?'revoke':'grant');
        if(this.requests.has(peer.id)) button.title=t('requested');
        button.addEventListener('click', () => {
          const message = control.showRequest ? {kind:'request-control' as const} : {kind:'set-control' as const,action:control.grantActive?'revoke' as const:'grant' as const,target:peer.id};
          void browser.runtime.sendMessage(message).then(()=>this.refresh()).catch(()=>{});
          if(control.showRequest) this.toasts?.show(t('requested'));
          else this.requests.delete(peer.id);
        }); row.append(button);
      }
      if(this.last?.amHost&&this.last.protocolVersion===2&&peer.id!==this.last.self&&!peer.reconnecting){
        const kick=document.createElement('button');kick.type='button';kick.className='btn peer-action';kick.textContent=t('removePeer');
        let confirmedUntil=0;
        kick.addEventListener('click',()=>{
          if(Date.now()>confirmedUntil){confirmedUntil=Date.now()+5000;kick.textContent=t('confirmRemove');window.setTimeout(()=>{if(kick.isConnected)kick.textContent=t('removePeer');},5000);return;}
          kick.disabled=true;void browser.runtime.sendMessage({kind:'kick-peer',target:peer.id}).then(()=>this.refresh()).catch(()=>{kick.disabled=false;});
        });row.append(kick);
      }
      box.append(row);
    }
    if(focusedPeer) box.querySelector<HTMLButtonElement>(`button[data-peer="${focusedPeer}"]`)?.focus({preventScroll:true});
  }
  private setFullscreen(fullscreen: boolean): void {
    if (!this.shadow) return;
    const changed = fullscreen !== this.fullscreen;
    const surfaces = [...this.shadow.querySelectorAll<HTMLElement>('.hud-transform')];
    const before = surfaces.map(el=>el.getBoundingClientRect());
    this.fullscreen = fullscreen;
    this.$('hud').dataset.fullscreen = String(fullscreen);
    this.$('shell').style.translate = fullscreen ? 'none' : `${this.position.x}px ${this.position.y}px`;
    this.chat?.setFullscreen(fullscreen);
    this.broadcastShortcut(true);
    if(changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      surfaces.forEach((el,i)=>{
        const after=el.getBoundingClientRect(), old=before[i];
        if(!old.width||!after.width) return;
        el.getAnimations().forEach(animation=>animation.cancel());
        el.animate([{transform:`translate(${old.left-after.left}px,${old.top-after.top}px) scale(${old.width/after.width},${old.height/after.height})`,transformOrigin:'top left'},{transform:'none',transformOrigin:'top left'}],{duration:300,easing:'cubic-bezier(.23,1,.32,1)'});
      });
    }
    for(const el of surfaces) wakeSurface(el);
  }
  private broadcastShortcut(force = false): void {
    if (this.suspended) return;
    const available = this.fullscreen && !!this.last?.connected && !this.destroyed;
    if (!force && available === this.shortcutAvailable) return;
    this.shortcutAvailable = available;
    void browser.runtime.sendMessage({kind:'hud-fullscreen',fullscreen:available}).catch(()=>{});
  }
  private enableDrag(signal: AbortSignal): void {
    const shell = this.$('shell');
    const positions = new Map<HTMLElement, {x:number;y:number}>();
    let drag: {id:number;el:HTMLElement;x:number;y:number;left:number;top:number;width:number;height:number;baseX:number;baseY:number}|null = null;
    this.shadow!.addEventListener('pointerdown', event => {
      if (!(event instanceof PointerEvent) || event.button !== 0 || drag) return;
      const target = event.target as Element;
      if (target.closest('button,input,select,textarea,a,label,iframe,[contenteditable=true],#private-chat')) return;
      const el = this.fullscreen ? target.closest<HTMLElement>('.hud-surface') : shell;
      if (!el || !shell.contains(target)) return;
      const rect = el.getBoundingClientRect(), base = this.fullscreen ? positions.get(el) ?? {x:0,y:0} : this.position;
      drag = {id:event.pointerId,el,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top,width:rect.width,height:rect.height,baseX:base.x,baseY:base.y};
      el.setPointerCapture(event.pointerId);
      event.preventDefault();
    }, {signal});
    this.shadow!.addEventListener('pointermove', event => {
      if (!(event instanceof PointerEvent) || !drag || event.pointerId !== drag.id) return;
      const dx = Math.max(8-drag.left,Math.min(innerWidth-drag.width-8-drag.left,event.clientX-drag.x));
      const dy = Math.max(8-drag.top,Math.min(innerHeight-drag.height-8-drag.top,event.clientY-drag.y));
      const position = {x:drag.baseX+dx,y:drag.baseY+dy};
      if (this.fullscreen) positions.set(drag.el,position); else this.position=position;
      drag.el.style.translate = `${position.x}px ${position.y}px`;
    }, {signal});
    for (const type of ['pointerup','pointercancel','lostpointercapture']) this.shadow!.addEventListener(type,()=>{drag=null;},{signal});
    const reset = () => {
      drag=null; positions.clear(); this.position={x:0,y:0}; shell.style.translate='none';
      this.shadow!.querySelectorAll<HTMLElement>('.hud-surface').forEach(el=>el.style.translate='none');
    };
    window.addEventListener('resize',reset,{signal});
    document.addEventListener('fullscreenchange',reset,{signal});
  }
  showNotice(text: string, error = false): void { this.toasts?.show(translateNotice(text), error); }
  applyBanner(msg: BannerMsg): void { this.banner?.apply(msg); }
  unmount(): void {
    this.destroyed = true;
    this.operation++;
    this.broadcastShortcut(true);
    if(this.poll) clearInterval(this.poll); this.poll=null;
    this.nativeCleanup?.(); this.nativeCleanup=null;
    this.controller?.abort(); this.chat?.destroy(); this.captions?.destroy(); this.banner?.destroy(); this.toasts?.destroy();
    browser.runtime.onMessage.removeListener(this.onMessage);
    if(this.onStorage) browser.storage.onChanged.removeListener(this.onStorage);
    this.layer?.destroy(); this.layer=null; this.shadow=null;
  }
}

function validServer(raw:string):boolean {return normalizeRelayUrl(raw)!==null;}
function safeInvitePage(raw:string):string {const safe=normalizeNavigationUrl(raw);if(safe)return safe;try{const url=new URL(raw);url.hash='';url.search='';url.username='';url.password='';return url.href;}catch{return '';}}
