// Durable Object «Room»: держит до 10 сокетов одной комнаты и релеит между ними.
// Вся логика решений — в roomLogic.ts (чисто, тестируемо). Здесь только обвязка сокетов:
// назначение connId, roster-карта, рассылка ROSTER, инъекция `from`, снапшот-реквесты.
// Сервер — defense-in-depth: тот же permission-гейт дублируется на клиенте.

import { CHAT_SERVER_COOLDOWN_MS } from '../../extension/src/shared/chat';
import { parseWire } from '../../extension/src/shared/protocol';
import type {
  ControlMessage,
  JoinMessage,
  ModeMessage,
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
}

export class Room {
  private peers = new Map<number, Entry>();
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

    if (this.peers.size >= MAX_PEERS) {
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
    const done = () => this.cleanup(entry);
    ws.addEventListener('close', done);
    ws.addEventListener('error', done);
  }

  private handleMessage(entry: Entry, raw: unknown): void {
    if (!this.peers.has(entry.state.connId)) return;
    const now = Date.now();
    if (!entry.state.joined && now - entry.acceptedAt >= JOIN_DEADLINE_MS) {
      this.closeEntry(entry, 1008, 'join timeout'); return;
    }
    if (typeof raw !== 'string') { this.closeEntry(entry, 1003, 'text messages required'); return; }
    if (oversizedText(raw)) { this.closeEntry(entry, 1009, 'message too large'); return; }
    if (!takeMessageToken(entry.budget, now)) { this.closeEntry(entry, 1008, 'message rate exceeded'); return; }
    const msg = parseWire(raw);
    if (!msg || !validClientNumbers(msg) || msg.type === 'ROSTER' || msg.type === 'SNAPSHOT_REQ') {
      this.closeEntry(entry, 1008, 'invalid message'); return;
    }
    if (!entry.state.joined && msg.type !== 'JOIN') { this.closeEntry(entry, 1008, 'join required'); return; }
    if (entry.state.joined && msg.type === 'JOIN') { this.closeEntry(entry, 1008, 'already joined'); return; }
    entry.lastSeenAt = now;

    if (msg.type === 'CHAT') {
      if (now - entry.lastChatAt < CHAT_SERVER_COOLDOWN_MS) return;
      entry.lastChatAt = now;
    }
    this.dispatch(entry, msg);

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
      this.peers.delete(id); // вручную: close-событие могло не прийти (полу-открытый сокет)
      try { e.ws.close(1001, 'stale'); } catch { /* уже мёртв */ }
    }
    if (this.peers.size > 0) { this.reelectHost(); this.broadcastRoster(); }
  }

  /** JOIN: закрепляем имя, переизбираем host, рассылаем ROSTER, просим у host снапшот новичку. */
  private onJoin(entry: Entry, msg: JoinMessage): void {
    if (entry.room !== null && msg.room !== entry.room) { this.closeEntry(entry, 1008, 'room mismatch'); return; }
    entry.state.joined = true;
    entry.state.name = msg.name;
    const host = this.reelectHost();
    this.broadcastRoster();
    this.requestSnapshotIfPeer(entry, host);
  }

  /** MODE: переключаем detach, переизбираем host (detached-host заменяется), при un-detach просим снапшот. */
  private onMode(entry: Entry, msg: ModeMessage): void {
    entry.state.detached = msg.detached;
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

  /** Релей STATE/BUFFER/AD/BEAT/CHAT/PING по решению decide(). */
  private relay(entry: Entry, msg: WireMessage): void {
    const d = decide(msg, entry.state, this.states().length);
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

  /** SNAPSHOT_REQ хосту, если новичок/re-sync не сам host. */
  private requestSnapshotIfPeer(entry: Entry, host: number | null): void {
    if (host === null || host === entry.state.connId) return;
    const h = this.peers.get(host);
    if (h) this.trySend(h.ws, JSON.stringify({ type: 'SNAPSHOT_REQ', target: entry.state.connId }));
  }

  /** Переизбрать host по roomLogic.electHost и проставить флаги isHost. */
  private reelectHost(): number | null {
    const states = this.states();
    const host = electHost(states);
    for (const e of this.peers.values()) {
      e.state.isHost = host !== null && e.state.connId === host;
    }
    return host;
  }

  /** Разослать каждому персональный ROSTER (свой self). */
  private broadcastRoster(): void {
    const states = this.states();
    for (const e of this.peers.values()) {
      if (!e.state.joined) continue;
      this.trySend(e.ws, JSON.stringify(shapeRoster(states, e.state.connId)));
    }
  }

  /** Уход участника: удаляем, переизбираем host, рассылаем ROSTER остатку. */
  private cleanup(entry: Entry): void {
    if (!this.peers.delete(entry.state.connId)) return;
    this.pendingReap.delete(entry.ws);
    if (!entry.state.joined) return;
    if (this.peers.size === 0) return; // пусто — DO простаивает, чистить нечего
    this.reelectHost();
    this.broadcastRoster();
  }

  private states(): PeerState[] {
    return [...this.peers.values()].filter(e => e.state.joined).map((e) => e.state);
  }

  private closeEntry(entry: Entry, code: number, reason: string): void {
    this.cleanup(entry);
    try { entry.ws.close(code, reason); } catch { /* Transport already closed. */ }
  }

  /** Alarms reap silent sockets without needing another message or connection. */
  async alarm(): Promise<void> {
    this.nextAlarmAt = 0;
    this.reapDead();
    await this.scheduleReap();
  }

  private scheduleReap(): Promise<void> {
    if (!this.peers.size || !this.storage) return Promise.resolve();
    let next = Date.now() + REAP_INTERVAL_MS;
    for (const entry of this.peers.values()) {
      next = Math.min(next, entry.state.joined ? entry.lastSeenAt + STALE_PEER_MS : entry.acceptedAt + JOIN_DEADLINE_MS);
    }
    if (this.nextAlarmAt && this.nextAlarmAt <= next) return this.alarmWrite;
    this.nextAlarmAt = next;
    const scheduledAt = next;
    this.alarmWrite = this.alarmWrite.catch(() => {}).then(() => this.storage!.setAlarm(scheduledAt)).catch(error => {
      if (this.nextAlarmAt === scheduledAt) this.nextAlarmAt = 0;
      throw error;
    });
    return this.alarmWrite;
  }

  /** Сериализация с инъекцией from (перезапись любого клиентского from → санитайз). */
  private serialize(msg: WireMessage, from: number | null): string {
    if (from === null) return JSON.stringify(msg);
    return JSON.stringify({ ...(msg as unknown as Record<string, unknown>), from });
  }

  private trySend(ws: WebSocket, data: string): void {
    try {
      ws.send(data);
    } catch {
      // Сокет мёртв — НЕ ждём (не)приходящего close: помечаем на реапинг. Не удаляем прямо
      // здесь, т.к. trySend зовётся ВНУТРИ цикла рассылки (мутация peers на ходу). reapDead()
      // в конце handleMessage вычистит помеченные и разошлёт свежий roster.
      this.pendingReap.add(ws);
    }
  }
}
