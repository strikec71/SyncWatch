import { isValidRoomCode } from './room-code';
import { isValidChatText } from './chat';
export { CHAT_TEXT_MAX } from './chat';

// Единый источник правды по формату сообщений в WebSocket.
// Импортируется и расширением (esbuild), и сервером (wrangler).
//
// Фаза A: сервер стал roster-aware и штампует identity отправителя.
// `connId` — per-room монотонный integer, назначается Durable Object при accept
// сокета; меньший connId = старший (оперативный кандидат в host). `self`/`from`/`to`
// — это всегда connId. Клиент НИКОГДА не доверяет `from`, присланному другим клиентом:
// сервер сам вставляет `from` при релее (см. room.ts).

export interface WireMeta {
  commandId?: string;
  epoch?: string;
  generation?: number;
  seq?: number;
}
export interface SessionMessage extends WireMeta {
  type: 'SESSION'; version: 2; resumeToken: string; resumed: boolean;
  /** Relay explicitly supports JOIN without fallback to new membership. */
  resumeOnly?: true;
}
export interface AckMessage extends WireMeta {
  type: 'ACK'; commandId: string; status: 'applied' | 'ignored' | 'rejected';
  code?: 'NOT_PERMITTED' | 'STALE_MEDIA' | 'DUPLICATE' | 'INVALID_TARGET' | 'NOT_AVAILABLE' | 'RATE_LIMITED';
}
export interface KickMessage extends WireMeta { type: 'KICK'; target: number; }
export interface LeaveMessage extends WireMeta { type: 'LEAVE'; }
export interface UndoMessage extends WireMeta { type: 'UNDO'; }
export interface UndoAvailableMessage extends WireMeta { type: 'UNDO_AVAILABLE'; expiresAt: number; remainingMs:number; }
export interface ReadyMessage extends WireMeta { type: 'READY'; ready: boolean; }
export interface WaitMessage extends WireMeta {
  type: 'WAIT'; active: boolean; reason: 'start' | 'buffer' | 'stall';
  deadline: number; remainingMs:number; waiting: number[]; paused: boolean;
}
export type PlayerAction = 'play' | 'pause' | 'seek' | 'rate';

/** client → server: вход в комнату; несёт имя устройства для roster. */
export interface JoinMessage extends WireMeta {
  type: 'JOIN';
  version?: 2;
  resumeToken?: string;
  /** Require an existing membership for background restart recovery. */
  resumeOnly?: true;
  room: string;
  name: string;
}

/** Одна строка roster. `id` — connId участника. Присутствует в ROSTER.peers. */
export interface RosterPeer {
  id: number;
  name: string;
  isHost: boolean;
  hasControl: boolean;
  detached: boolean;
  reconnecting?: boolean;
}

export function countLivePeers(peers: Iterable<RosterPeer>): number {
  let count = 0;
  for (const peer of peers) if (!peer.reconnecting) count++;
  return count;
}

/** server → client при ЛЮБОМ изменении roster (join/leave/host/control/mode).
 *  `peers` включает ВСЕХ, себя в том числе. `self` говорит клиенту, какой id — его.
 *  Join/left клиент выводит diff-ом последовательных ROSTER (PEER удалён). */
export interface RosterMessage extends WireMeta {
  type: 'ROSTER';
  self: number;
  peers: RosterPeer[];
}

/** Команда плеера — основная единица синхронизации.
 *  `paused` — снимок play/pause отправителя (политика last-writer-wins, см. CLAUDE.md инвариант 4).
 *  `to?`  — направленная отправка (host → один connId), для снапшотов. Ставит клиент.
 *  `from?`— connId отправителя, ВСТАВЛЯЕТСЯ СЕРВЕРОМ при релее. На хопе client→server отсутствует. */
export interface StateMessage extends WireMeta {
  type: 'STATE';
  action: PlayerAction;
  currentTime: number;
  rate?: number;
  paused: boolean;
  ts: number;
  to?: number;
  from?: number;
}

/** host → server. Выдать/забрать право управления у участника. */
export interface ControlMessage extends WireMeta {
  type: 'CONTROL';
  action: 'grant' | 'revoke';
  target: number;
}

/** client → server. Переключить соло/синхрон (detach). Сервер правит roster и рассылает ROSTER. */
export interface ModeMessage extends WireMeta {
  type: 'MODE';
  detached: boolean;
}

/** server → host. «Запушь STATE-снапшот участнику `target`.»
 *  Шлётся при новом join и при un-detach. Host отвечает STATE{...,to:target}. */
export interface SnapshotReqMessage extends WireMeta {
  type: 'SNAPSHOT_REQ';
  target: number;
}

/** Буферизация. `from` вставляет сервер при релее. */
export interface BufferMessage extends WireMeta {
  type: 'BUFFER';
  buffering: boolean;
  currentTime: number;
  ts: number;
  from?: number;
  /** Relay-selected compatibility hold for rooms with synchronized v1 clients. */
  legacyWait?: true;
}

/** Heartbeat коррекции дрейфа — шлёт ТОЛЬКО host. `from` вставляет сервер. */
export interface BeatMessage extends WireMeta {
  type: 'BEAT';
  currentTime: number;
  playing: boolean;
  ts: number;
  from?: number;
}

/** Граница рекламы у отправителя. `from` вставляет сервер при релее. */
export interface AdMessage extends WireMeta {
  type: 'AD';
  ad: boolean;
  ts: number;
  from?: number;
  legacyWait?: true;
}

/** Синхрон идентичности контента (Фаза 2/3). `scope:'page'` — URL страницы вкладки
 *  (аниме-сайты меняют серию сменой адреса, напр. jut.su); `scope:'player'` — выбор
 *  внутри плеера без смены URL (Kodik: серия/сезон/озвучка в `sig`). Направленный `to`
 *  (host→новичку в снапшоте) выставляет клиент; `from` вставляет сервер при релее.
 *  Одно из `url`/`sig` по scope: page → `url` (≤2048), player → `sig` (≤512). */
export interface NavMessage extends WireMeta {
  type: 'NAV';
  scope: 'page' | 'player';
  url?: string;
  sig?: string;
  ts: number;
  to?: number;
  from?: number;
}

/** guest → server: «прошу право управления». Сервер релеит ТОЛЬКО текущему host,
 *  вставляя `from` = connId просителя. Host решает (жмёт CONTROL grant на его строке). */
export interface RequestControlMessage extends WireMeta {
  type: 'REQUEST_CONTROL';
  from?: number; // ВСТАВЛЯЕТ СЕРВЕР при релее host'у; на хопе client→server отсутствует.
}

/** Plain-text room chat; sender identity is stamped by the relay. */
export interface ChatMessage extends WireMeta {
  type: 'CHAT';
  text: string;
  ts: number;
  from?: number;
}

/** WS keepalive против засыпания SW. Сервер ПОГЛОЩАЕТ его и НЕ релеит. */
export interface PingMessage extends WireMeta {
  type: 'PING';
  ts: number;
}

export type ClientMessage =
  | KickMessage | LeaveMessage | UndoMessage | ReadyMessage
  | JoinMessage
  | StateMessage
  | ControlMessage
  | ModeMessage
  | RequestControlMessage
  | BufferMessage
  | BeatMessage
  | AdMessage
  | NavMessage
  | ChatMessage
  | PingMessage;

export type ServerMessage =
  | SessionMessage | AckMessage | UndoAvailableMessage | WaitMessage
  | RosterMessage
  | StateMessage
  | SnapshotReqMessage
  | RequestControlMessage
  | BufferMessage
  | BeatMessage
  | AdMessage
  | NavMessage
  | ChatMessage;

export type WireMessage = ClientMessage | ServerMessage;

// ─────────────────────────────────────────────────────────────────────────────
// Валидация на границе (используется сервером; тот же валидатор, что мы отгружаем).
// Никогда не доверяем произвольному входу: строка → JSON.parse → объект с known type
// → каждое поле нужного примитива. Всё «не то» → null. `from`, присланный клиентом,
// не доверяется на уровне сервера (перезаписывается при релее); здесь просто пропускаем
// его как опциональное число, если оно синтаксически валидно.
// ─────────────────────────────────────────────────────────────────────────────

const ACTIONS: ReadonlySet<string> = new Set(['play', 'pause', 'seek', 'rate']);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
function isStr(v: unknown): v is string {
  return typeof v === 'string';
}
function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}
/** optional finite number: absent → ok, present → must be finite. */
function optNum(v: unknown): boolean {
  return v === undefined || isNum(v);
}
/** optional integer connId. */
function optInt(v: unknown): boolean {
  return v === undefined || isInt(v);
}

function validRosterPeer(v: unknown): v is RosterPeer {
  return (
    isObj(v) &&
    isInt(v.id) &&
    isStr(v.name) &&
    isBool(v.isHost) &&
    isBool(v.hasControl) &&
    isBool(v.detached) && (v.reconnecting===undefined||isBool(v.reconnecting))
  );
}

/**
 * Валидирует один wire-message. Принимает сырую строку (WebSocket frame) ИЛИ уже
 * распарсенный объект. Возвращает типизированное сообщение или null.
 */
function parseWireBody(raw: unknown): WireMessage | null {
  let obj: unknown = raw;
  if (isStr(raw)) {
    if (raw.length > 16384) return null;
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isObj(obj) || !isStr(obj.type)) return null;

  switch (obj.type) {
    case 'SESSION':
      return obj.version === 2 && token(obj.resumeToken) && isBool(obj.resumed)
        ? { type: 'SESSION', version: 2, resumeToken: obj.resumeToken, resumed: obj.resumed, ...(obj.resumeOnly === true ? { resumeOnly: true as const } : {}) } : null;
    case 'ACK':
      return token(obj.commandId) && ['applied','ignored','rejected'].includes(String(obj.status)) &&
        (obj.code === undefined || ['NOT_PERMITTED','STALE_MEDIA','DUPLICATE','INVALID_TARGET','NOT_AVAILABLE','RATE_LIMITED'].includes(String(obj.code)))
        ? { type: 'ACK', commandId: obj.commandId, status: obj.status as AckMessage['status'], ...(obj.code ? {code: obj.code as AckMessage['code']} : {}) } : null;
    case 'KICK': return isInt(obj.target) && obj.target > 0 ? {type:'KICK',target:obj.target} : null;
    case 'LEAVE': case 'UNDO': return {type:obj.type};
    case 'UNDO_AVAILABLE': return isNum(obj.expiresAt) && obj.expiresAt >= 0 && isNum(obj.remainingMs) && obj.remainingMs>=0 && obj.remainingMs<=15000 ? {type:'UNDO_AVAILABLE', expiresAt:obj.expiresAt,remainingMs:obj.remainingMs} : null;
    case 'READY': return isBool(obj.ready) ? {type:'READY',ready:obj.ready} : null;
    case 'WAIT': return isBool(obj.active) && ['start','buffer','stall'].includes(String(obj.reason)) &&
      isNum(obj.deadline) && obj.deadline >= 0 && isNum(obj.remainingMs) && obj.remainingMs>=0 && obj.remainingMs<=30000 && isBool(obj.paused) && Array.isArray(obj.waiting) && obj.waiting.length <= 10 && obj.waiting.every(v=>isInt(v)&&v>0)
      ? {type:'WAIT',active:obj.active,reason:obj.reason as WaitMessage['reason'],deadline:obj.deadline,remainingMs:obj.remainingMs,waiting:obj.waiting as number[],paused:obj.paused} : null;
    case 'JOIN':
      if (!isValidRoomCode(obj.room) || !isStr(obj.name) || obj.name.length > 80 ||
          (obj.version !== undefined && obj.version !== 2) ||
          (obj.resumeToken !== undefined && !token(obj.resumeToken)) ||
          (obj.resumeOnly !== undefined && (obj.resumeOnly !== true || obj.version !== 2 || !token(obj.resumeToken)))) return null;
      return {
        type: 'JOIN', room: obj.room, name: obj.name,
        ...(obj.version === 2 ? { version: 2 as const } : {}),
        ...(token(obj.resumeToken) ? { resumeToken: obj.resumeToken } : {}),
        ...(obj.resumeOnly === true ? { resumeOnly: true as const } : {}),
      };

    case 'STATE':
      if (
        !isStr(obj.action) ||
        !ACTIONS.has(obj.action) ||
        !isNum(obj.currentTime) ||
        !isBool(obj.paused) ||
        !isNum(obj.ts) ||
        !optNum(obj.rate) ||
        !optInt(obj.to) ||
        !optInt(obj.from)
      ) {
        return null;
      }
      return {
        type: 'STATE',
        action: obj.action as PlayerAction,
        currentTime: obj.currentTime,
        paused: obj.paused,
        ts: obj.ts,
        ...(obj.rate !== undefined ? { rate: obj.rate as number } : {}),
        ...(obj.to !== undefined ? { to: obj.to as number } : {}),
        ...(obj.from !== undefined ? { from: obj.from as number } : {}),
      };

    case 'CONTROL':
      return (obj.action === 'grant' || obj.action === 'revoke') && isInt(obj.target)
        ? { type: 'CONTROL', action: obj.action, target: obj.target }
        : null;

    case 'MODE':
      return isBool(obj.detached) ? { type: 'MODE', detached: obj.detached } : null;

    case 'SNAPSHOT_REQ':
      return isInt(obj.target) ? { type: 'SNAPSHOT_REQ', target: obj.target } : null;

    case 'ROSTER': {
      if (!isInt(obj.self) || !Array.isArray(obj.peers)) return null;
      if (!obj.peers.every(validRosterPeer)) return null;
      return { type: 'ROSTER', self: obj.self, peers: obj.peers.map(v=>({id:v.id,name:v.name,isHost:v.isHost,hasControl:v.hasControl,detached:v.detached,...(v.reconnecting!==undefined?{reconnecting:v.reconnecting}: {})})) };
    }

    case 'BUFFER':
      return isBool(obj.buffering) && isNum(obj.currentTime) && isNum(obj.ts) && optInt(obj.from)
        ? {
            type: 'BUFFER',
            buffering: obj.buffering,
            currentTime: obj.currentTime,
            ts: obj.ts,
            ...(obj.from !== undefined ? { from: obj.from as number } : {}),
            ...(obj.legacyWait === true ? { legacyWait: true } : {}),
          }
        : null;

    case 'BEAT':
      return isNum(obj.currentTime) && isBool(obj.playing) && isNum(obj.ts) && optInt(obj.from)
        ? {
            type: 'BEAT',
            currentTime: obj.currentTime,
            playing: obj.playing,
            ts: obj.ts,
            ...(obj.from !== undefined ? { from: obj.from as number } : {}),
          }
        : null;

    case 'AD':
      return isBool(obj.ad) && isNum(obj.ts) && optInt(obj.from)
        ? {
            type: 'AD',
            ad: obj.ad,
            ts: obj.ts,
            ...(obj.from !== undefined ? { from: obj.from as number } : {}),
            ...(obj.legacyWait === true ? { legacyWait: true } : {}),
          }
        : null;

    case 'NAV': {
      // scope из allowlist; page → url (≤2048), player → sig (≤512). Схему http/https
      // проверяют И сервер (decide), И клиент при применении (normalizeSyncUrl). Строим
      // объект строго по scope — лишнее поле другого scope не проносим.
      if ((obj.scope !== 'page' && obj.scope !== 'player') || !isNum(obj.ts) || !optInt(obj.to) || !optInt(obj.from)) {
        return null;
      }
      const tail = {
        ts: obj.ts,
        ...(obj.to !== undefined ? { to: obj.to as number } : {}),
        ...(obj.from !== undefined ? { from: obj.from as number } : {}),
      };
      if (obj.scope === 'page') {
        return isStr(obj.url) && obj.url.length <= 2048
          ? { type: 'NAV', scope: 'page', url: obj.url, ...tail }
          : null;
      }
      return isStr(obj.sig) && obj.sig.length <= 512
        ? { type: 'NAV', scope: 'player', sig: obj.sig, ...tail }
        : null;
    }

    case 'REQUEST_CONTROL':
      return optInt(obj.from)
        ? { type: 'REQUEST_CONTROL', ...(obj.from !== undefined ? { from: obj.from as number } : {}) }
        : null;

    case 'CHAT': {
      if (!isNum(obj.ts) || !optInt(obj.from) || !isValidChatText(obj.text)) return null;
      return {
        type: 'CHAT', text: obj.text.trim(), ts: obj.ts,
        ...(obj.from !== undefined ? { from: obj.from as number } : {}),
      };
    }

    case 'PING':
      return isNum(obj.ts) ? { type: 'PING', ts: obj.ts } : null;

    default:
      return null;
  }
}

function token(v: unknown): v is string { return typeof v === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(v); }
/** Shared optional v2 metadata. Untrusted extra properties never survive this boundary. */
export function parseWire(raw: unknown): WireMessage | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') { if(raw.length>16384)return null; try { obj=JSON.parse(raw); } catch{return null;} }
  if(!isObj(obj))return null;
  const msg=parseWireBody(obj); if(!msg)return null;
  if(obj.commandId!==undefined&&!token(obj.commandId))return null;
  if(obj.epoch!==undefined&&!token(obj.epoch))return null;
  for(const key of ['seq','generation'] as const) if(obj[key]!==undefined&&(!Number.isSafeInteger(obj[key])||(obj[key] as number)<0))return null;
  return {...msg,...(token(obj.commandId)?{commandId:obj.commandId}:{}),...(token(obj.epoch)?{epoch:obj.epoch}:{}),
    ...(obj.seq!==undefined?{seq:obj.seq as number}:{}),...(obj.generation!==undefined?{generation:obj.generation as number}:{})};
}
