// Durable Object «Room»: держит до 10 сокетов одной комнаты и релеит между ними.
// Вся логика решений — в roomLogic.ts (чисто, тестируемо). Здесь только обвязка сокетов:
// назначение connId, roster-карта, рассылка ROSTER, инъекция `from`, снапшот-реквесты.
// Сервер — defense-in-depth: тот же permission-гейт дублируется на клиенте.

import { CHAT_SERVER_COOLDOWN_MS } from '../../extension/src/shared/chat';
import { parseWire } from '../../extension/src/shared/protocol';
import type {
  AckMessage,
  ControlMessage,
  JoinMessage,
  ModeMessage,
  StateMessage,
  WireMessage,
} from '../../extension/src/shared/protocol';
import { decide, electHost, shapeRoster, staleConnIds } from './roomLogic';
import type { PeerState } from './roomLogic';
import { isValidRoomCode } from '../../extension/src/shared/room-code';
import {
  createMessageBudget, takeMessageToken, oversizedText, validClientNumbers,
  JOIN_DEADLINE_MS, REAP_INTERVAL_MS, STALE_PEER_MS, TRUSTED_ROOM_HEADER,
} from './security';
import type { MessageBudget } from './security';

const MAX_PEERS = 10;
const RESUME_GRACE_MS = 30_000;
const LONG_WAIT_MS = 5_000;
const MAX_WAIT_MS = 30_000;
const COMMAND_TYPES = new Set(['STATE','NAV','CONTROL','MODE','KICK','UNDO','READY','CHAT','REQUEST_CONTROL']);
const MEDIA_TYPES = new Set(['STATE','NAV','BEAT','BUFFER','AD','READY','UNDO']);
type Receipt = AckMessage;
interface Lease {entry:Entry;expires:number;generation:number;}


// Реапинг «мёртвых» сокетов: участник, молчащий дольше — считается отвалившимся, даже если
// событие close не пришло (полу-открытый TCP / выгрузка MV3 SW). Порог с запасом БОЛЬШЕ
// клиентского keepalive-PING (Chrome ~30с, Firefox ~60с), чтобы НЕ выгнать живого-но-паузного
// участника: 2 мин = терпим 1–3 пропущенных пинга. Активный зритель шлёт BEAT/STATE чаще.
interface Entry {
  ws: WebSocket;
  state: PeerState;
  /** Date.now() последнего входящего от этого сокета (любое сообщение, вкл. PING). */
  lastSeenAt: number;
  lastChatAt: number;
  acceptedAt: number;
  room: string | null;
  budget: MessageBudget;
  v2?: boolean;
  resumeToken?: string;
  receipts?: Map<string, Receipt>;
  retain?: boolean;
  ready?: boolean;
  stalledAt?: number;
  stallReason?:'buffer'|'stall';
  waitExpired?: boolean;
  buffering?: boolean;
  ad?: boolean;
  legacyBufferFrom?: number;
  legacyAdFrom?: number;
}

export class Room {
  private versionedSockets = new WeakSet<WebSocket>();
  private peers = new Map<number, Entry>();
  private epoch = crypto.randomUUID();
  private seq = 0;
  private generation = 0;
  private leases = new Map<string, Lease>();
  // An original host can reclaim its role on resume. Only live peers receive host privileges.
  private reservedHostId: number | null = null;
  private lastState: StateMessage | null = null;
  private started = false;
  private desiredPaused = true;
  private waiting: {reason:'start'|'buffer'|'stall';deadline:number;count?:number} | null = null;
  private undo: {time:number;generation:number;expires:number} | null = null;
  private nextConnId = 1; // монотонный per-room; никогда не переиспользуется
  private pendingReap = new Set<WebSocket>(); // сокеты, чей send бросил — вычистить после рассылки

  private nextAlarmAt = 0;
  private alarmWrite: Promise<void> = Promise.resolve();
  private storage: DurableObjectStorage | null;

  constructor(state: DurableObjectState, _env: unknown) { this.storage = state.storage ?? null; }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET' } });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const room = request.headers.get(TRUSTED_ROOM_HEADER);
    if (!isValidRoomCode(room)) return new Response('Invalid room route', { status: 403 });
    // Real Durable Objects always have storage. Fail closed if alarm scheduling
    // cannot be supplied; socket-only unit harnesses may call private accept.
    if (!this.storage) return new Response('Room unavailable', { status: 503 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.accept(server, room);
    try { await this.scheduleReap(); }
    catch {
      for (const entry of this.peers.values()) if (entry.ws === server) this.closeEntry(entry, 1011, 'room unavailable');
      return new Response('Room unavailable', { status: 503 });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  private accept(ws: WebSocket, room: string | null = null): void {
    // Reclaim expired slots before capacity checks, even if no peer sent traffic.
    this.reapDead();
    ws.accept();

    if (this.peers.size >= MAX_PEERS + this.leases.size) {
      ws.close(1013, 'room full');
      return;
    }

    const connId = this.nextConnId++;
    const entry: Entry = {
      ws,
      state: { connId, name: '', isHost: false, hasControl: false, detached: false, joined: false },
      lastSeenAt: Date.now(),
      lastChatAt: -Infinity,
      acceptedAt: Date.now(), room, budget: createMessageBudget(Date.now()),
    };
    this.peers.set(connId, entry);

    ws.addEventListener('message', (evt: MessageEvent) => {
      this.handleMessage(entry, evt.data);
    });
    let closed = false;
    const done = () => {
      if (closed) return;
      closed = true;
      this.cleanup(entry);
      // Accepted WebSockets require a close response to complete the handshake.
      try { if (ws.readyState === WebSocket.CLOSING) ws.close(1000, 'closed'); } catch { /* Transport already gone. */ }
    };
    ws.addEventListener('close', done);
    ws.addEventListener('error', done);
  }

  private handleMessage(entry: Entry, raw: unknown): void {
    if (this.peers.get(entry.state.connId) !== entry) return;
    const now = Date.now();
    this.expireLeases();
    if (!entry.state.joined && now - entry.acceptedAt >= JOIN_DEADLINE_MS) {
      this.closeEntry(entry, 1008, 'join timeout'); return;
    }
    if (typeof raw !== 'string') { this.closeEntry(entry, 1003, 'text messages required'); return; }
    if (oversizedText(raw)) { this.closeEntry(entry, 1009, 'message too large'); return; }
    if (!takeMessageToken(entry.budget, now)) { this.closeEntry(entry, 1008, 'message rate exceeded'); return; }
    const msg = parseWire(raw);
    if (!msg || !validClientNumbers(msg) || ['ROSTER','SNAPSHOT_REQ','SESSION','ACK','WAIT','UNDO_AVAILABLE'].includes(msg.type)) {
      this.closeEntry(entry, 1008, 'invalid message'); return;
    }
    if (!entry.state.joined && msg.type !== 'JOIN') { this.closeEntry(entry, 1008, 'join required'); return; }
    if (entry.state.joined && msg.type === 'JOIN') { this.closeEntry(entry, 1008, 'already joined'); return; }
    entry.lastSeenAt = now;

    if (entry.state.joined && msg.type !== 'LEAVE') {
      const id = msg.commandId;
      if (entry.v2 && COMMAND_TYPES.has(msg.type) && !id) { this.closeEntry(entry,1008,'command id required'); return; }
      const previous = id ? entry.receipts?.get(id) : undefined;
      if(previous) {this.trySend(entry.ws,JSON.stringify(previous));return;}
      if(entry.v2 && (msg.epoch !== this.epoch || (MEDIA_TYPES.has(msg.type) && msg.generation !== this.generation))) {
        this.ack(entry,msg,'rejected','STALE_MEDIA');return;
      }
      const size = this.liveStates().length;
      const allowed = msg.type === 'KICK' ? entry.state.isHost : msg.type === 'UNDO' ? !entry.state.detached && (size<=2||entry.state.isHost||entry.state.hasControl) : msg.type === 'READY' ? true : decide(msg,entry.state,size).kind !== 'drop';
      if(!allowed){this.ack(entry,msg,'rejected','NOT_PERMITTED');return;}
    }
    if (msg.type === 'CHAT') {
      if (now - entry.lastChatAt < CHAT_SERVER_COOLDOWN_MS) {
        this.ack(entry, msg, 'rejected', 'RATE_LIMITED');
        return;
      }
      entry.lastChatAt = now;
    }
    if(msg.type==='CONTROL'&&(msg.target===entry.state.connId||!this.peers.get(msg.target)?.state.joined)){this.ack(entry,msg,'rejected','INVALID_TARGET');return;}
    if(msg.type==='KICK') {
      const target=this.peers.get(msg.target);
      const lease=[...this.leases.values()].find(l=>l.entry.state.connId===msg.target);
      if(msg.target===entry.state.connId||(lease&&msg.target===this.reservedHostId)||(!target&&!lease)){this.ack(entry,msg,'rejected','INVALID_TARGET');return;}
      if(lease&&lease.entry.resumeToken)this.leases.delete(lease.entry.resumeToken);
      if(target)this.closeEntry(target,4003,'removed by host');
      this.reelectHost();this.broadcastRoster();this.ack(entry,msg,'applied');return;
    }
    if(msg.type==='LEAVE'){this.closeEntry(entry,1000,'left');return;}
    if(msg.type==='READY') {
      const recovered = msg.ready && entry.waitExpired && !entry.state.detached;
      entry.ready = msg.ready;
      if (msg.ready) {
        entry.stalledAt = 0;
        entry.waitExpired = false;
      } else if (!entry.stalledAt) {
        entry.stalledAt = now;
        entry.stallReason = 'stall';
      }
      this.updateWait();
      if (recovered) this.sendRecoverySnapshot(entry, now);
      this.ack(entry,msg,'applied');this.queueReap();return;
    }
    if(msg.type==='UNDO') {
      if(!this.undo||this.undo.generation!==this.generation||this.undo.expires<now){this.ack(entry,msg,'rejected','NOT_AVAILABLE');return;}
      const time=this.undo.time;this.undo=null;
      this.lastState={type:'STATE',action:'seek',currentTime:time,paused:this.desiredPaused,rate:this.lastState?.rate??1,ts:now,from:entry.state.connId};
      this.seq++;this.broadcastMessage(this.lastState);this.broadcastUndo();this.ack(entry,msg,'applied');return;
    }
    if(msg.type==='NAV'&&msg.to===undefined){
      this.generation++;this.started=false;this.lastState=null;this.undo=null;
      if(this.waiting)this.broadcastMessage({type:'WAIT',active:false,reason:this.waiting.reason,deadline:0,remainingMs:0,waiting:[],paused:true});
      this.waiting=null;this.desiredPaused=true;
      for (const e of this.peers.values()) {
        e.ready = !e.v2;
        e.stalledAt = 0;
        e.waitExpired = false;
        e.buffering = false;
        e.ad = false;
      }
      this.broadcastUndo();
    }
    let relayed = msg;
    if(msg.type==='STATE'&&msg.to!==undefined&&entry.state.isHost&&!this.lastState){this.lastState={...msg,to:undefined,from:entry.state.connId,ts:now};this.desiredPaused=msg.paused;this.started=!msg.paused;}
    if(msg.type==='STATE'&&msg.to===undefined){
      if(msg.action==='seek'&&this.lastState){
        const current = this.playheadAt(this.lastState, now);
        if(Math.abs(current-msg.currentTime)>=5)this.undo={time:current,generation:this.generation,expires:now+15_000};
      }
      const currentTime = this.waiting && this.lastState && msg.action !== 'seek'
        ? this.lastState.currentTime : msg.currentTime;
      relayed = { ...msg, currentTime };
      this.lastState={...relayed,from:entry.state.connId,ts:now};this.desiredPaused=msg.paused;
    }
    if(msg.type==='BUFFER'||msg.type==='AD'){
      if (msg.type === 'BUFFER') entry.buffering = msg.buffering;
      else entry.ad = msg.ad;
      const blocked = Boolean(entry.buffering || entry.ad);
      if (blocked || !entry.v2) entry.ready = !blocked;
      if (blocked) {
        entry.stalledAt ||= now;
        entry.stallReason = 'buffer';
      } else {
        entry.stalledAt = 0;
      }
    }
    if(COMMAND_TYPES.has(msg.type)||msg.type==='BUFFER'||msg.type==='AD')this.seq++;
    this.dispatch(entry, relayed);
    if(msg.type==='STATE'&&msg.to===undefined){
      if(!this.started&&!msg.paused){this.started=true;this.startWait('start');}
      this.broadcastUndo();
    }
    this.updateWait();this.ack(entry,msg,'applied');this.queueReap();

    // После рассылки — вычищаем мёртвые сокеты: те, чей send бросил (pendingReap), и молчащие
    // дольше порога (сюда попадает «призрак», чей close не пришёл). Раз на сообщение — дёшево (≤10).
    this.reapDead();
  }

  private dispatch(entry: Entry, msg: WireMessage): void {
    switch (msg.type) {
      case 'JOIN':
        this.onJoin(entry, msg);
        return;
      case 'MODE':
        this.onMode(entry, msg);
        return;
      case 'CONTROL':
        this.onControl(entry, msg);
        return;
      default:
        this.relay(entry, msg);
        return;
    }
  }

  /** Реапинг мёртвых участников: сначала те, чей send бросил (pendingReap), затем молчащие
   *  дольше STALE_PEER_MS (staleConnIds). Удаляем без ожидания (не)приходящего close-события,
   *  затем один раз переизбираем host и рассылаем актуальный roster. */
  private reapDead(): void {
    const dead: number[] = [];
    for (const [id, e] of this.peers) if (this.pendingReap.has(e.ws)) dead.push(id);
    this.pendingReap.clear();

    const now = Date.now();
    const stale = staleConnIds(
      [...this.peers.values()].map((e) => ({ connId: e.state.connId, lastSeenAt: e.lastSeenAt })),
      now,
      STALE_PEER_MS,
    );
    for (const id of stale) if (!dead.includes(id)) dead.push(id);
    for (const [id, entry] of this.peers) {
      if (!entry.state.joined && now - entry.acceptedAt >= JOIN_DEADLINE_MS && !dead.includes(id)) dead.push(id);
    }
    if (dead.length === 0) return;

    for (const id of dead) {
      const e = this.peers.get(id);
      if (!e) continue;
      this.cleanup(e); // preserve a bounded resume lease after transport failure
      try { e.ws.close(1001, 'stale'); } catch { /* уже мёртв */ }
    }
    this.expireLeases();
    if (this.peers.size > 0) { this.reelectHost(); this.broadcastRoster(); }
  }

  /** JOIN: закрепляем имя, переизбираем host, рассылаем ROSTER, просим у host снапшот новичку. */
  private onJoin(entry: Entry, msg: JoinMessage): void {
    if (entry.room !== null && msg.room !== entry.room) { this.closeEntry(entry, 1008, 'room mismatch'); return; }
    this.expireLeases();
    let resumed=false;
    let resumedLease: Lease | undefined;
    if(msg.version===2&&msg.resumeToken){
      const lease=this.leases.get(msg.resumeToken);
      const live=[...this.peers.values()].find(e=>e!==entry&&e.resumeToken===msg.resumeToken&&e.room===entry.room);
      const prior=lease?.entry??live;
      if(prior&&prior.room===entry.room){
        resumedLease = lease;
        this.leases.delete(msg.resumeToken);this.peers.delete(entry.state.connId);
        if(live){this.peers.delete(live.state.connId);try{live.ws.close(4000,'session resumed');}catch{}}
        entry.state={...prior.state};entry.receipts=prior.receipts;entry.lastChatAt=prior.lastChatAt;resumed=true;
        this.peers.set(entry.state.connId,entry);
      }
    }
    if (!resumed && msg.resumeOnly) {
      this.closeEntry(entry, 4004, 'resume unavailable');
      return;
    }
    if(!resumed&&this.liveStates().length+this.leases.size>=MAX_PEERS){this.closeEntry(entry,1013,'room full');return;}
    entry.v2=msg.version===2;entry.ready=!entry.v2;entry.retain=entry.v2;
    if(entry.v2){entry.resumeToken=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');entry.receipts??=new Map();}
    entry.state.joined = true;
    entry.state.name = msg.name;
    const host = this.reelectHost();
    if (entry.v2) this.versionedSockets.add(entry.ws);
    if(entry.v2)this.trySend(entry.ws,JSON.stringify({type:'SESSION',version:2,resumeToken:entry.resumeToken,resumed,resumeOnly:true}));
    this.broadcastRoster();
    if (host === entry.state.connId && !entry.state.detached && resumedLease?.generation === this.generation) {
      this.sendRecoverySnapshot(entry, Date.now());
    } else {
      this.requestSnapshotIfPeer(entry, host);
    }
    if (this.waiting && !this.usesLegacyWait()) this.sendWait(entry);
    this.broadcastUndo();
  }

  /** MODE: переключаем detach, переизбираем host (detached-host заменяется), при un-detach просим снапшот. */
  private onMode(entry: Entry, msg: ModeMessage): void {
    entry.state.detached = msg.detached;
    if (msg.detached) {
      entry.buffering = false;
      entry.ad = false;
      entry.legacyBufferFrom = undefined;
      entry.legacyAdFrom = undefined;
    }
    const host = this.reelectHost();
    this.broadcastRoster();
    if (!msg.detached) this.requestSnapshotIfPeer(entry, host);
  }

  /** CONTROL: только host выдаёт/забирает право управления. */
  private onControl(entry: Entry, msg: ControlMessage): void {
    if (!entry.state.isHost) return;
    const target = this.peers.get(msg.target);
    if (!target?.state.joined) return;
    target.state.hasControl = msg.action === 'grant';
    this.broadcastRoster();
  }

  /** Релей STATE/BEAT/CHAT/PING по решению decide(). */
  private relay(entry: Entry, msg: WireMessage): void {
    // Compatibility interruptions are emitted from room state so concurrent
    // sources cannot release a hold that another participant still needs.
    if (msg.type === 'BUFFER' || msg.type === 'AD') return;
    // A timed-out host's playhead belongs to the stalled player until it is realigned.
    if (msg.type === 'BEAT' && entry.waitExpired) return;
    if(msg.type==='BEAT'&&!this.waiting&&entry.state.isHost){this.lastState={type:'STATE',action:msg.playing?'play':'pause',rate:1,...this.lastState,currentTime:msg.currentTime,paused:!msg.playing,ts:Date.now(),from:entry.state.connId};}
    const d = decide(msg, entry.state, this.liveStates().length);
    switch (d.kind) {
      case 'consume':
        // PING keepalive: эхо-понг ТОЛЬКО отправителю (не фанаут). Обновляет его
        // lastRecvAt, чтобы watchdog не рвал здоровое-но-тихое соединение. Дрейф не
        // трогает — это PING, а не BEAT (см. фикс ложного реконнекта, чекпоинт A).
        if (msg.type === 'PING') this.trySend(entry.ws, this.serialize(msg, null));
        return;
      case 'drop':
        return;
      case 'toHost': {
        // REQUEST_CONTROL → только текущему host, from = проситель. Host — по флагу isHost
        // (держится корректным reelectHost при каждом join/leave/mode; НЕ переизбираем тут, RB1).
        const host = [...this.peers.values()].find((e) => e.state.isHost);
        if (!host || host.state.connId === entry.state.connId) return; // нет host / сам host — молча роняем
        this.trySend(host.ws, this.serialize(msg, d.target));
        return;
      }
      case 'broadcast': {
        const data = this.serialize(msg, d.inject ? entry.state.connId : null);
        for (const [id, e] of this.peers) {
          if (id !== entry.state.connId && e.state.joined) this.trySend(e.ws, data);
        }
        return;
      }
      case 'directed': {
        const target = this.peers.get(d.target);
        if (!target?.state.joined) return; // Never deliver state to an unjoined transport.
        this.trySend(target.ws, this.serialize(msg, d.inject ? entry.state.connId : null));
        return;
      }
    }
  }

  private playheadAt(state: StateMessage, now: number): number {
    if (state.paused || this.desiredPaused || this.waiting) return state.currentTime;
    return state.currentTime + Math.max(0, now - state.ts) / 1000 * (state.rate ?? 1);
  }

  private sendRecoverySnapshot(entry: Entry, now: number): void {
    const state = this.lastState;
    if (!state) return;
    const rate = state.rate ?? 1;
    const paused = this.desiredPaused;
    const snapshot: WireMessage = {
      type: 'STATE',
      action: paused ? 'pause' : 'play',
      currentTime: this.playheadAt(state, now),
      paused,
      rate,
      ts: now,
      to: entry.state.connId,
    };
    this.seq++;
    this.trySend(entry.ws, JSON.stringify(snapshot));
  }

  /** SNAPSHOT_REQ хосту, если новичок/re-sync не сам host. */
  private requestSnapshotIfPeer(entry: Entry, host: number | null): void {
    if (host === null || host === entry.state.connId) return;
    const h = this.peers.get(host);
    if (h) this.trySend(h.ws, JSON.stringify({ type: 'SNAPSHOT_REQ', target: entry.state.connId }));
  }

  /** Переизбрать host по roomLogic.electHost и проставить флаги isHost. */
  private reelectHost(): number | null {
    const reserved = this.reservedHostId === null ? undefined : this.peers.get(this.reservedHostId)?.state;
    if (reserved?.detached || (!reserved && !this.leasesHoldHost())) this.reservedHostId = null;
    const host = reserved?.joined && !reserved.detached ? reserved.connId : electHost(this.liveStates());
    for (const e of this.peers.values()) {
      e.state.isHost = host !== null && e.state.connId === host;
    }
    return host;
  }

  /** Разослать каждому персональный ROSTER (свой self). */
  private broadcastRoster(): void {
    const live = this.liveStates();
    const now = Date.now();
    const reconnecting = [...this.leases.values()]
      .filter(lease => lease.expires > now)
      .map(({ entry }) => ({ ...entry.state, isHost: false }));
    for (const e of this.peers.values()) {
      if (!e.state.joined) continue;
      const roster = shapeRoster(e.v2 ? [...live, ...reconnecting] : live, e.state.connId);
      if (e.v2) roster.peers = roster.peers.map(p => ({ ...p, reconnecting: !this.peers.has(p.id) }));
      this.trySend(e.ws, JSON.stringify(roster));
    }
  }

  /** Уход участника: удаляем, переизбираем host, рассылаем ROSTER остатку. */
  private cleanup(entry: Entry): void {
    if(this.peers.get(entry.state.connId)!==entry)return;
    this.peers.delete(entry.state.connId);
    if(entry.retain&&entry.resumeToken&&entry.state.joined){
      if (entry.state.isHost && !entry.state.detached && this.reservedHostId === null) {
        this.reservedHostId = entry.state.connId;
      }
      this.leases.set(entry.resumeToken,{entry,expires:Date.now()+RESUME_GRACE_MS,generation:this.generation});
      this.queueReap();
    }
    this.pendingReap.delete(entry.ws);
    if (!entry.state.joined) return;
    this.reelectHost();
    if (this.peers.size === 0) return; // пусто — DO простаивает, чистить нечего
    this.broadcastRoster();this.updateWait();
  }

  private liveStates(): PeerState[] {
    return [...this.peers.values()].filter(e => e.state.joined).map(e => e.state);
  }

  private leasesHoldHost(): boolean {
    return this.reservedHostId !== null && [...this.leases.values()].some(({ entry, expires }) =>
      entry.state.connId === this.reservedHostId && expires > Date.now());
  }

  private closeEntry(entry: Entry, code: number, reason: string): void {
    entry.retain=false;
    this.cleanup(entry);
    try { entry.ws.close(code, reason); } catch { /* Transport already closed. */ }
  }

  /** Alarms reap silent sockets without needing another message or connection. */
  async alarm(): Promise<void> {
    this.nextAlarmAt = 0;
    this.reapDead();
    this.expireLeases();this.updateWait();
    await this.scheduleReap();
  }

  private scheduleReap(): Promise<void> {
    if ((!this.peers.size && !this.leases.size) || !this.storage) return Promise.resolve();
    const now = Date.now();
    let next = now + REAP_INTERVAL_MS;
    for (const entry of this.peers.values()) {
      next = Math.min(next, entry.state.joined ? entry.lastSeenAt + STALE_PEER_MS : entry.acceptedAt + JOIN_DEADLINE_MS);
    }
    for(const l of this.leases.values())next=Math.min(next,l.expires);
    if(this.waiting)next=Math.min(next,this.waiting.deadline);
    if (!this.usesLegacyWait()) next = Math.min(next, Math.max(now + 100, this.stallWaitDeadline()));
    if (this.nextAlarmAt && this.nextAlarmAt <= next) return this.alarmWrite;
    this.nextAlarmAt = next;
    const scheduledAt = next;
    this.alarmWrite = this.alarmWrite.catch(() => {}).then(() => this.storage!.setAlarm(scheduledAt)).catch(error => {
      if (this.nextAlarmAt === scheduledAt) this.nextAlarmAt = 0;
      throw error;
    });
    return this.alarmWrite;
  }

  private queueReap():void {
    void this.scheduleReap().catch(()=>{
      this.leases.clear();
      for(const e of [...this.peers.values()])this.closeEntry(e,1011,'room unavailable');
    });
  }
  private expireLeases():void {
    let changed=false;
    for(const [token,lease] of this.leases)if(lease.expires<=Date.now()){this.leases.delete(token);changed=true;}
    if(changed){this.reelectHost();this.broadcastRoster();}
  }
  private ack(e:Entry,msg:WireMessage,status:Receipt['status'],code?:Receipt['code']):void {
    if(!e.v2||!msg.commandId)return;
    const receipt:Receipt={type:'ACK',commandId:msg.commandId,status,...(code?{code}:{})};
    e.receipts??=new Map();e.receipts.set(msg.commandId,receipt);
    while(e.receipts.size>128)e.receipts.delete(e.receipts.keys().next().value!);
    this.trySend(e.ws,JSON.stringify(receipt));
  }
  private broadcastMessage(msg:object):void {
    const data = JSON.stringify(msg);
    const v2Only = 'type' in msg && (msg.type === 'WAIT' || msg.type === 'UNDO_AVAILABLE');
    for (const e of this.peers.values()) if (e.state.joined && (!v2Only || e.v2)) this.trySend(e.ws, data);
  }
  private broadcastUndo():void {this.broadcastMessage({type:'UNDO_AVAILABLE',expiresAt:this.undo?.expires??0,remainingMs:Math.min(15_000,Math.max(0,(this.undo?.expires??0)-Date.now()))});}
  private usesLegacyWait(): boolean {
    return [...this.peers.values()].some(e => e.state.joined && !e.state.detached && !e.v2);
  }

  private updateLegacyWait(legacy: boolean): void {
    const synced = [...this.peers.values()].filter(e => e.state.joined && !e.state.detached);
    for (const recipient of synced) {
      const buffer = legacy ? synced.find(e => e !== recipient && e.buffering) : undefined;
      const ad = legacy ? synced.find(e => e !== recipient && e.ad) : undefined;
      const bufferFrom = recipient.legacyBufferFrom;
      const adFrom = recipient.legacyAdFrom;
      const sendBuffer = (from: number, buffering: boolean) => this.trySend(recipient.ws, JSON.stringify({
        type: 'BUFFER', buffering, from, legacyWait: true,
        currentTime: this.lastState?.currentTime ?? 0, ts: Date.now(),
      }));
      const sendAd = (from: number, active: boolean) => this.trySend(recipient.ws, JSON.stringify({
        type: 'AD', ad: active, from, legacyWait: true, ts: Date.now(),
      }));

      // Activate a new hold before releasing a different kind of interruption.
      // Keep the same sender ID for both edges of each aggregate hold.
      if (buffer && bufferFrom === undefined) {
        recipient.legacyBufferFrom = buffer.state.connId;
        sendBuffer(buffer.state.connId, true);
      }
      if (ad && adFrom === undefined) {
        recipient.legacyAdFrom = ad.state.connId;
        sendAd(ad.state.connId, true);
      }
      if (!buffer && bufferFrom !== undefined) {
        recipient.legacyBufferFrom = undefined;
        sendBuffer(bufferFrom, false);
      }
      if (!ad && adFrom !== undefined) {
        recipient.legacyAdFrom = undefined;
        sendAd(adFrom, false);
      }
    }
  }

  private pendingReady():Entry[] {return [...this.peers.values()].filter(e=>e.state.joined&&!e.state.detached&&e.v2&&!e.ready&&!e.waitExpired);}

  private stallWaitDeadline(): number {
    let deadline = Infinity;
    if (this.waiting || this.desiredPaused) return deadline;
    for (const entry of this.pendingReady()) {
      if (entry.stalledAt) deadline = Math.min(deadline, entry.stalledAt + LONG_WAIT_MS);
    }
    return deadline;
  }

  private sendWait(e:Entry):void {
    if(!this.waiting || !e.v2)return;
    this.trySend(e.ws,JSON.stringify({type:'WAIT',active:true,...this.waiting,remainingMs:Math.min(MAX_WAIT_MS,Math.max(0,this.waiting.deadline-Date.now())),waiting:this.pendingReady().map(e=>e.state.connId),paused:this.desiredPaused}));
  }
  private startWait(reason:'start'|'buffer'|'stall'):void {
    const count = this.pendingReady().length;
    if (this.usesLegacyWait() || this.waiting || !count) return;
    const now = Date.now();
    if (this.lastState) {
      // Freeze the running timeline at the start of the hold.
      this.lastState = { ...this.lastState, currentTime: this.playheadAt(this.lastState, now), ts: now };
    }
    this.waiting = { reason, deadline: now + MAX_WAIT_MS, count };
    for(const e of this.peers.values())if(e.state.joined)this.sendWait(e);
    this.queueReap();
  }
  private updateWait():void {
    const legacy = this.usesLegacyWait();
    if (legacy) {
      this.updateLegacyWait(true);
      const wait = this.waiting;
      this.waiting = null;
      if (wait) {
        if (this.lastState) this.lastState = { ...this.lastState, ts: Date.now() };
        this.broadcastMessage({
          type: 'WAIT', active: false, reason: wait.reason, deadline: 0,
          remainingMs: 0, waiting: [], paused: this.desiredPaused,
        });
      }
      return;
    }
    if(!this.waiting){
      if (this.stallWaitDeadline() <= Date.now()) {
        this.startWait(this.pendingReady().some(e => e.stallReason === 'buffer') ? 'buffer' : 'stall');
      }
      this.updateLegacyWait(false);
      return;
    }
    this.updateLegacyWait(false);
    const pending=this.pendingReady();
    const now = Date.now();
    if(pending.length&&!this.desiredPaused&&now<this.waiting.deadline){if(pending.length!==this.waiting.count){this.waiting.count=pending.length;for(const e of this.peers.values())if(e.state.joined)this.sendWait(e);}return;}
    if(now>=this.waiting.deadline)for(const e of pending)e.waitExpired=true;
    const wait=this.waiting;this.waiting=null;
    this.broadcastMessage({type:'WAIT',active:false,reason:wait.reason,deadline:0,remainingMs:0,waiting:[],paused:this.desiredPaused});
    if (this.lastState) {
      this.lastState = {
        ...this.lastState, action: this.desiredPaused ? 'pause' : 'play', paused: this.desiredPaused, ts: now,
      };
      this.seq++;
      this.broadcastMessage(this.lastState);
    }
  }

  /** Сериализация с инъекцией from (перезапись любого клиентского from → санитайз). */
  private serialize(msg: WireMessage, from: number | null): string {
    if (from === null) return JSON.stringify(msg);
    return JSON.stringify({ ...(msg as unknown as Record<string, unknown>), from });
  }

  private trySend(ws: WebSocket, data: string): void {
    try {
      if (!this.versionedSockets.has(ws)) { ws.send(data); return; }
      const obj=JSON.parse(data) as Record<string,unknown>;
      ws.send(JSON.stringify({...obj,epoch:this.epoch,seq:this.seq,generation:this.generation}));
    } catch {
      // Сокет мёртв — НЕ ждём (не)приходящего close: помечаем на реапинг. Не удаляем прямо
      // здесь, т.к. trySend зовётся ВНУТРИ цикла рассылки (мутация peers на ходу). reapDead()
      // в конце handleMessage вычистит помеченные и разошлёт свежий roster.
      this.pendingReap.add(ws);
    }
  }
}
