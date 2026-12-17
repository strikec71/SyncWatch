import { parseHealth } from '../shared/playback-health';
import { updatePlayerHealth } from './diagnostics';
import { activePlayerFrame } from './presence';
// WebSocket-жизнецикл хаба ПО ВКЛАДКАМ: connect/disconnect на конкретную `Session`,
// hardened reconnect (backoff с джиттером в самой сессии), dead-socket watchdog, onWire.
// Zombie-gate инвариант сохранён: КАЖДЫЙ обработчик сокета гейтится `s.ws !== ws`.
// Аларм-тики (keepalive/reconnect) итерируют все сессии — их гоняет index.ts.

import browser from '../shared/browser';
import { loadSettings, ensureDeviceName } from '../shared/settings';
import { isValidRoomCode, normalizeRoomCode } from '../shared/room-code';
import { normalizeRelayUrl, normalizeNavigationUrl } from '../shared/security';
import { parseWire } from '../shared/protocol';
import type {
  StateMessage,
  BeatMessage,
  NavMessage,
  ChatMessage,
  SnapshotReqMessage,
  RosterMessage,
  RequestControlMessage,
} from '../shared/protocol';
import {
  type Session,
  getSession,
  peekSession,
  recordDiagnostic,
  sendReady,
  sendWire,
  clearPendingCommands,
  settleCommand,
  amHost,
  KEEPALIVE_ALARM,
  RECONNECT_ALARM,
  BACKOFF_BASE,
  BACKOFF_CAP,
  BACKOFF_JITTER,
  WATCHDOG_SILENCE_MS,
  IDLE_DISCONNECT_MS,
  isIdleExpired,
  shouldAutoResume,
} from './state';
import {
  applyRoster,
  notifyEvent,
  notifyPopup,
  clearBlocks,
  pushControlRequest,
} from './roster';
import {
  applyRemoteState,
  onRemoteBuffer,
  onRemoteAd,
  onRemoteBeat,
  clearLegacyPlaybackHold,
  sendToActiveFrame,
  pushSnapshot,
  navigating,
} from './sync';
import { applyRemoteNav, interruptNavigation } from './nav';
import { onRemoteChat, resetChatSession } from './chat';
import { loadAcceptedSessions, updateAcceptedSession, viewingOrigin } from './session-recovery';

const CONNECT_TIMEOUT_MS = 12000;
let loadingRecovery = true;
const cancelledRecovery = new Set<number>();
const recovering = new WeakSet<Session>();
const resumeOnlySupported = new WeakSet<Session>();

export function skipStartupRecovery(tabId: number): void {
  if (loadingRecovery) cancelledRecovery.add(tabId);
}

export function cancelStoredRecovery(tabId: number): Promise<void> {
  skipStartupRecovery(tabId);
  return updateAcceptedSession(tabId);
}

export async function restoreAcceptedSessions(): Promise<void> {
  try {
    const records = await loadAcceptedSessions();
    await Promise.all(records.map(async record => {
      const { tabId, room, relay, origin, token, lastActivityAt, detached } = record;
      if (cancelledRecovery.has(tabId) || peekSession(tabId)?.connectEpoch) return;
      const now = Date.now();
      if (lastActivityAt > now || now - lastActivityAt >= IDLE_DISCONNECT_MS) {
        void updateAcceptedSession(tabId);
        return;
      }
      const s = getSession(tabId);
      s.approvedOrigin = origin;
      s.resumeRoom = relay + '|' + room;
      s.resumeToken = token;
      s.detached = detached;
      s.lastActivityAt = lastActivityAt;
      recovering.add(s);
      await retryConnection(s, room, relay);
    }));
  } catch { /* Session storage may be unavailable in this browser. */ }
  finally {
    loadingRecovery = false;
    cancelledRecovery.clear();
  }
}

function stopRecovery(s: Session): void {
  resetChatSession(s);
  recovering.delete(s);
  s.resumeToken = '';
  resumeOnlySupported.delete(s);
  s.intentionalClose = true;
  cancelReconnect(s);
  void updateAcceptedSession(s.tabId);
}

export function checkpointAcceptedSession(s: Session): void {
  if (!s.connected || !resumeOnlySupported.has(s) || !s.resumeToken || !s.approvedOrigin) return;
  void updateAcceptedSession(s.tabId, {
    tabId: s.tabId,
    relay: s.serverUrl,
    room: s.room,
    origin: s.approvedOrigin,
    token: s.resumeToken,
    lastActivityAt: s.lastActivityAt,
    detached: s.detached,
  });
}

export function cancelRecoveryOnNavigation(s: Session, url: string): void {
  if (recovering.has(s) && viewingOrigin(url) !== s.approvedOrigin) {
    s.connectEpoch++;
    stopRecovery(s);
    teardownSocket(s);
  }
}

async function retryConnection(s: Session, room: string, relay?: string): Promise<void> {
  const epoch = s.connectEpoch + 1;
  try {
    const result = await connect(s, room, relay);
    if (result.ok) return;
  } catch { /* Browser APIs may be unavailable during shutdown. */ }
  if (s.connectEpoch === epoch && recovering.has(s)) stopRecovery(s);
}

/** Чистый расчёт задержки реконнекта: min(CAP, BASE·2^attempt) + джиттер (Фаза A). */
export function computeBackoff(attempt: number, rand: number = Math.random()): number {
  const exp = Math.min(BACKOFF_CAP, BACKOFF_BASE * 2 ** Math.max(0, attempt));
  return exp + Math.floor(rand * BACKOFF_JITTER);
}

/** Установить соединение вкладки к её комнате. `s.tabId` уже задан (при роутинге connect).
 *  Комната/сервер приходят от вызывающего (per-tab), остальное — из глобальных настроек. */
export async function connect(
  s: Session,
  room: string,
  serverUrl?: string,
  approvedPageUrl?: string,
): Promise<{ ok: boolean; error?: string }> {
  const epoch = ++s.connectEpoch;
  if (approvedPageUrl !== undefined) {
    skipStartupRecovery(s.tabId);
    if (recovering.has(s)) {
      stopRecovery(s);
      teardownSocket(s, false);
    }
  }
  const settings = await loadSettings();
  if (s.connectEpoch !== epoch) return { ok: false, error: 'CONNECT_CANCELLED' };
  const useRoom = typeof room === 'string' ? normalizeRoomCode(room) : '';
  const fail = (error: string) => {
    if (!s.connected) { s.connectionState = 'error'; s.error = error; notifyPopup(s); }
    return { ok: false, error };
  };
  if (serverUrl !== undefined && typeof serverUrl !== 'string') return fail('SERVER_INVALID');
  const requestedRelay = serverUrl ?? (s.serverUrl || settings.serverUrl);
  if (!isValidRoomCode(useRoom)) return fail('ROOM_INVALID');
  if (!requestedRelay) return fail('SERVER_REQUIRED');
  const useServer = normalizeRelayUrl(requestedRelay);
  if (!useServer) return fail('SERVER_INVALID');
  const trusted = (settings as typeof settings & { trustedRelayUrls?: string[] }).trustedRelayUrls ?? [];
  const approvedRelays = new Set([settings.serverUrl, ...trusted].map(normalizeRelayUrl).filter(Boolean));
  if (!approvedRelays.has(useServer)) return fail('RELAY_NOT_APPROVED');
  const name = await ensureDeviceName();
  if (s.connectEpoch !== epoch) return { ok: false, error: 'CONNECT_CANCELLED' };
  if (recovering.has(s)) {
    try {
      const tab = await browser.tabs.get(s.tabId);
      if (s.connectEpoch !== epoch) return { ok: false, error: 'CONNECT_CANCELLED' };
      if (!settings.autoConnect || Date.now() - s.lastActivityAt >= IDLE_DISCONNECT_MS ||
          viewingOrigin(tab.url) !== s.approvedOrigin ||
          (tab.pendingUrl !== undefined && viewingOrigin(tab.pendingUrl) !== s.approvedOrigin)) {
        stopRecovery(s);
        return fail('CONNECT_CANCELLED');
      }
      s.navSuspended = false;
      s.pageUrl = normalizeNavigationUrl(tab.url) ?? '';
    } catch {
      if (s.connectEpoch !== epoch) return { ok: false, error: 'CONNECT_CANCELLED' };
      stopRecovery(s);
      return fail('CONNECT_CANCELLED');
    }
  }
  if (approvedPageUrl !== undefined) void updateAcceptedSession(s.tabId);
  const resumeRoom=useServer+'|'+useRoom;
  if(s.resumeRoom!==resumeRoom){s.resumeToken='';s.resumeRoom=resumeRoom;}
  if (s.reconnectTimer != null) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }
  if (!s.chatSessionId || s.room !== useRoom || s.serverUrl !== useServer) {
    resetChatSession(s, crypto.randomUUID());
  }
  teardownSocket(s, false);
  s.protocolVersion=0;s.negotiationQueue=[];s.serverEpoch='';s.lastSequence=0;clearPendingCommands(s);s.undoUntil=0;s.undoServerUntil=0;s.wait=undefined;
  s.deviceName = name.slice(0, 80);
  s.autoConnect = settings.autoConnect;
  s.intentionalClose = false;
  s.idleClosed = false;
  s.driftThreshold = settings.driftThreshold;
  s.room = useRoom;
  s.serverUrl = useServer;
  if (approvedPageUrl !== undefined) {
    s.navTransition = undefined;
    s.navSource = undefined;
    s.pageDocument = undefined;
    const page = normalizeNavigationUrl(approvedPageUrl);
    s.approvedOrigin = page ? new URL(page).origin : '';
    s.navSuspended = page === null;
    s.pageUrl = page ?? '';
    s.expectedNav = null;
    s.expectedSig = null;
    s.lastNavSentAt = 0;
    s.lastSigSentAt = 0;
    s.lastLeftUrl = '';
    s.initialRoomNavUntil = Date.now() + 60000;
  }
  s.error = undefined;
  s.connectionState = s.reconnectAttempt > 0 ? 'reconnecting' : 'connecting';
  notifyPopup(s);
  const url = `${useServer}/room/${encodeURIComponent(useRoom)}`;

  try {
    const ws = new WebSocket(url);
    s.ws = ws;
    const onConnectTimeout = () => {
      if (s.ws === ws && !s.connected) onSocketDown(s);
    };
    let connectTimeout = setTimeout(onConnectTimeout, CONNECT_TIMEOUT_MS);

    // Zombie-gate: события устаревшего сокета (заменённого в connect/реконнекте) НЕ
    // должны трогать сессию, кормить onWire или планировать реконнект. Иначе поздний
    // close старого сокета обнулит s.ws нового → «сокет-зомби» (приём жив, отправка мертва).
    ws.addEventListener('open', () => {
      if (s.ws !== ws) return;
      clearTimeout(connectTimeout);
      if (!sendWire(s, { type: 'JOIN', room: useRoom, name: s.deviceName, version: 2, ...(s.resumeToken ? { resumeToken: s.resumeToken } : {}), ...(recovering.has(s) ? { resumeOnly: true } : {}) })) {
        onSocketDown(s);
        return;
      }
      connectTimeout = setTimeout(onConnectTimeout, CONNECT_TIMEOUT_MS);
      if (s.detached) sendWire(s, { type: 'MODE', detached: true }); // соло переживает реконнект
    });
    ws.addEventListener('message', (evt) => {
      if (s.ws !== ws) return;
      const wasConnected = s.connected;
      onWire(s, evt.data);
      if (!wasConnected && s.connected) clearTimeout(connectTimeout);
    });
    ws.addEventListener('close', (event) => {
      clearTimeout(connectTimeout);
      if (s.ws !== ws) return;
      if(event.code===4003){
        stopRecovery(s);
        teardownSocket(s);
        s.error='REMOVED_BY_HOST';s.connectionState='error';notifyEvent(s,'removedByHost');notifyPopup(s);return;
      }
      if (event.code === 4004 && recovering.has(s)) {
        stopRecovery(s);
        teardownSocket(s);
        return;
      }
      if (event.code === 1013 && event.reason === 'room full') {
        // Capacity requires a deliberate retry; timer/alarm retries cannot make room.
        s.connectEpoch++;
        stopRecovery(s);
        teardownSocket(s);
        s.connectionState = 'error';
        s.error = 'ROOM_FULL';
        notifyEvent(s, 'ROOM_FULL');
        notifyPopup(s);
        return;
      }
      onSocketDown(s);
    });
    ws.addEventListener('error', () => { clearTimeout(connectTimeout); if (s.ws === ws) onSocketDown(s); });

    return { ok: true };
  } catch (e) {
    teardownSocket(s);
    return fail('CONNECT_FAILED');
  }
}

/** Пользователь отключил вкладку: реконнекта нет, backoff сброшен, сокет снят. */
export function disconnect(s: Session): void {
  s.connectEpoch++;
  sendWire(s,{type:'LEAVE'});
  stopRecovery(s);
  teardownSocket(s);
}

/** Снять текущий сокет и связанное состояние сессии. НЕ трогает backoff/intentionalClose. */
function teardownSocket(s: Session, publishStatus = true): void {
  interruptNavigation(s);
  const previous = s.ws;
  s.ws = null; // invalidate handlers before close, even if a socket dispatches synchronously
  if (previous) {
    try { previous.close(); } catch { /* already closed */ }
  }
  s.connected = false;
  s.connectionState = 'disconnected';
  s.error = undefined;
  s.myConnId = -1;
  s.roster.clear();
  s.negotiationQueue.length = 0;
  clearPendingCommands(s);s.wait=undefined;
  void browser.tabs.sendMessage(s.tabId,{kind:'room-hold',active:false,paused:true}).catch(()=>{});
  clearLegacyPlaybackHold(s);
  clearBlocks(s); // сброс per-peer блоков + гашение баннера
  if (publishStatus) notifyPopup(s);
}

/** Сокет упал (close/error/watchdog): снимаем и, если уместно, реконнектим. */
function onSocketDown(s: Session): void {
  const wasConnected = s.connected;
  if (wasConnected && !s.intentionalClose) notifyEvent(s, 'Соединение потеряно — переподключаюсь…');
  // Consumers must see reconnecting directly so the HUD and chat stay mounted.
  teardownSocket(s, s.intentionalClose);
  scheduleReconnect(s);
  if (!s.intentionalClose) {
    s.connectionState = s.autoConnect ? 'reconnecting' : 'error';
    s.error = wasConnected ? 'CONNECTION_LOST' : 'CONNECT_FAILED';
    notifyPopup(s);
  }
}

function scheduleReconnect(s: Session): void {
  if (s.intentionalClose || !s.autoConnect || !s.room) return;
  // Персистентный фолбэк: alarm переживает выгрузку service worker и разбудит нас, даже
  // если быстрый setTimeout ниже будет потерян (MV3 НЕ продлевает жизнь SW ради pending
  // setTimeout). Идемпотентно; период браузер клампит к минимуму (~30с). Снимается на
  // принятии комнаты, при disconnect и когда reconnectDecision → 'clear'.
  browser.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
  if (s.reconnectTimer != null) return;
  const delay = computeBackoff(s.reconnectAttempt);
  s.reconnectAttempt++;
  s.reconnectTimer = setTimeout(() => {
    s.reconnectTimer = null;
    void retryConnection(s, s.room);
  }, delay);
}

/** Решение alarm-фолбэка (чистое, тестируемое). `clear` — реконнект больше не нужен;
 *  `wait` — быстрый setTimeout ещё запланирован (SW жив), не мешаем;
 *  `connect` — форсируем попытку (типично после выгрузки SW: setTimeout был потерян). */
export type ReconnectDecision = 'clear' | 'wait' | 'connect';
export function reconnectDecision(p: {
  intentionalClose: boolean;
  autoConnect: boolean;
  room: string;
  connected: boolean;
  timerPending: boolean;
  idleClosed: boolean;
}): ReconnectDecision {
  // idle-закрытие: реконнекта по таймеру нет (возврат только по активности — shouldAutoResume).
  if (p.intentionalClose || p.idleClosed || !p.autoConnect || !p.room || p.connected) return 'clear';
  if (p.timerPending) return 'wait';
  return 'connect';
}

/** Тик персистентного фолбэка для одной сессии (вызывается из onAlarm по всем сессиям). */
export function reconnectTick(s: Session): void {
  if (s.ws) return; // connect() owns the socket until room acceptance or timeout
  const decision = reconnectDecision({
    intentionalClose: s.intentionalClose,
    autoConnect: s.autoConnect,
    room: s.room,
    connected: s.connected,
    timerPending: s.reconnectTimer != null,
    idleClosed: s.idleClosed,
  });
  if (decision === 'wait') return;      // SW жив, setTimeout дожмёт сам
  if (decision === 'connect') void retryConnection(s, s.room); // connect() сам снимет полу-открытый сокет
  // 'clear' — этой сессии реконнект не нужен; аларм гасит index.ts, когда он не нужен НИКОМУ.
}

/** Отменить запланированный реконнект и сбросить счётчик попыток (явное действие пользователя). */
export function cancelReconnect(s: Session): void {
  if (s.reconnectTimer != null) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }
  s.reconnectAttempt = 0;
}

/** Watchdog одной сессии: соединение живо, но молчит дольше порога — форсируем реконнект. */
export function checkWatchdog(s: Session): void {
  if (!s.connected || !s.ws) return;
  if (Date.now() - s.lastRecvAt > WATCHDOG_SILENCE_MS) {
    notifyEvent(s, 'Соединение зависло — переподключаюсь…');
    onSocketDown(s);
  }
}

/** Простой одной сессии: живой сокет без реальной активности просмотра дольше
 *  IDLE_DISCONNECT_MS → закрываем БЕЗ реконнекта (экономия серверного трафика на
 *  забытой вкладке-паузе). Возврат — только вручную. Сессию не забываем: островок
 *  покажет «не подключено» с пред-заполненной комнатой, готовой к повторному «Подключиться». */
export function checkIdle(s: Session): void {
  if (!isIdleExpired({
    connected: s.connected,
    intentionalClose: s.intentionalClose,
    lastActivityAt: s.lastActivityAt,
    now: Date.now(),
    idleMs: IDLE_DISCONNECT_MS,
  })) return;
  notifyEvent(s, 'Простой дольше 6 ч — соединение приостановлено, продолжится при просмотре');
  // idle-закрытие (НЕ ручное): intentionalClose НЕ ставим, реконнект по таймеру не планируем.
  // Сокет рвём (экономим трафик); вернёмся автоматически при первой активности (maybeResume).
  s.idleClosed = true;
  void updateAcceptedSession(s.tabId);
  cancelReconnect(s); // снять возможный отложенный таймер — не реконнектить по расписанию
  teardownSocket(s);  // close()→'close' придёт уже с s.ws===null (zombie-gate) → onSocketDown не сработает
}

/** Реальная активность просмотра после idle-закрытия → бесшовно переподключаемся.
 *  Возврат ТОЛЬКО по активности: idle-сессию таймерный реконнект не трогает
 *  (reconnectDecision→'clear'). Для не-idle сессий — no-op. */
export function maybeResume(s: Session): void {
  if (!shouldAutoResume({ idleClosed: s.idleClosed, room: s.room, intentionalClose: s.intentionalClose })) return;
  s.idleClosed = false;
  void connect(s, s.room);
}

function acceptRoom(s: Session): void {
  s.connected = true;
  s.connectionState = 'connected';
  s.error = undefined;
  s.lastActivityAt = Date.now();
  cancelReconnect(s);
  browser.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
  notifyEvent(s, `Подключено к комнате «${s.room}»`);
}

/** Диспетчер входящих WS-сообщений сессии. Валидируем общим parseWire (тем же, что сервер). */
function onWire(s: Session, raw: unknown): void {
  const msg = parseWire(raw);
  if (!msg) return; // мусор/невалидная форма — игнорируем
  s.lastRecvAt = Date.now();
  if (msg.type !== 'ACK') recordDiagnostic(s,msg.type,'received');

  if(msg.type==='SESSION'){
    if(s.protocolVersion!==0||!msg.epoch)return;
    if (recovering.has(s) && !msg.resumed) {
      // Older relays may ignore resumeOnly. Release any fallback membership immediately.
      try { s.ws?.send(JSON.stringify({ type: 'LEAVE', epoch: msg.epoch, generation: msg.generation ?? 0 })); } catch {}
      stopRecovery(s);
      teardownSocket(s);
      return;
    }
    recovering.delete(s);
    if (msg.resumeOnly) resumeOnlySupported.add(s);
    else resumeOnlySupported.delete(s);
    s.protocolVersion=2;s.serverEpoch=msg.epoch;s.generation=msg.generation??0;s.lastSequence=msg.seq??0;s.resumeToken=msg.resumeToken;
    acceptRoom(s);
    void browser.tabs.sendMessage(s.tabId,{kind:'media-context',epoch:s.serverEpoch,generation:s.generation}).catch(()=>{});
    recordDiagnostic(s,'SESSION',msg.resumed?'resumed':'joined');
    checkpointAcceptedSession(s);
    const ws = s.ws;
    const epoch = s.serverEpoch;
    const generation = s.generation;
    const frame=activePlayerFrame(s);
    void browser.tabs.sendMessage(s.tabId,{kind:'player-health',health:s.health},{frameId:frame}).then(raw=>{
      const health = parseHealth(raw);
      if (health && s.ws === ws && s.connected && s.serverEpoch === epoch && s.generation === generation) {
        updatePlayerHealth(s, health, frame);
      }
    }).catch(()=>{});
    for(const queued of s.negotiationQueue.splice(0))sendWire(s,queued);
    sendReady(s, !navigating(s) && s.health.ready);notifyPopup(s);return;
  }
  if (s.protocolVersion === 0) {
    // A v2 relay sends SESSION before its first ROSTER.
    if (msg.type !== 'ROSTER' || msg.epoch !== undefined || !msg.peers.some(peer => peer.id === msg.self)) return;
    if (recovering.has(s)) {
      stopRecovery(s);
      teardownSocket(s);
      return;
    }
    s.protocolVersion = 1;
    acceptRoom(s);
    applyRoster(s, msg);
    for (const queued of s.negotiationQueue.splice(0)) sendWire(s, queued);
    return;
  }
  let generationAdvanced = false;
  if(s.protocolVersion===2){
    if(msg.epoch!==s.serverEpoch)return;
    if(msg.type==='ACK'){
      const pending = settleCommand(s, msg.commandId, msg);
      if (pending || msg.status === 'rejected') {
        recordDiagnostic(s,pending?.type??'ACK',msg.status==='rejected'?(msg.code??'rejected'):msg.status);
      }
      if(pending?.type !== 'CHAT' && msg.status==='rejected'&&msg.code==='NOT_PERMITTED')notifyEvent(s,'commandDenied');
      if(pending?.type !== 'CHAT' && msg.status==='rejected'&&msg.code==='STALE_MEDIA')sendWire(s,{type:'MODE',detached:s.detached});
    }
    if(msg.generation!==undefined&&msg.generation<s.generation)return;
    if(msg.generation!==undefined&&msg.generation>s.generation){
      generationAdvanced = true;
      s.generation=msg.generation;s.undoUntil=0;s.undoServerUntil=0;s.wait=undefined;
      void browser.tabs.sendMessage(s.tabId,{kind:'media-context',epoch:s.serverEpoch,generation:s.generation}).catch(()=>{});
      sendReady(s, false);
    }
    if(msg.seq!==undefined&&msg.seq<s.lastSequence&&msg.type!=='ACK')return;
    s.lastSequence=Math.max(s.lastSequence,msg.seq??0);
  }
  switch (msg.type) {
    case 'ACK': break;
    case 'UNDO_AVAILABLE': if(msg.expiresAt!==s.undoServerUntil){s.undoServerUntil=msg.expiresAt;s.undoUntil=msg.remainingMs?Date.now()+msg.remainingMs:0;}notifyPopup(s);break;
    case 'WAIT':
      s.wait=msg.active?{reason:msg.reason,deadline:Date.now()+msg.remainingMs,count:msg.waiting.length,paused:msg.paused}:undefined;
      if (!s.detached && !generationAdvanced && !navigating(s)) {
        sendToActiveFrame(s, { kind: 'room-hold', active: msg.active, paused: msg.paused });
      }
      notifyPopup(s);break;
    case 'ROSTER':
      applyRoster(s, msg as RosterMessage);
      break;
    case 'STATE':
      applyRemoteState(s, msg as StateMessage);
      break;
    case 'BUFFER':
      if (s.protocolVersion !== 2 || msg.legacyWait) onRemoteBuffer(s, msg);
      break;
    case 'AD':
      if (s.protocolVersion !== 2 || msg.legacyWait) onRemoteAd(s, msg);
      break;
    case 'BEAT':
      onRemoteBeat(s, msg as BeatMessage);
      break;
    case 'NAV':
      void applyRemoteNav(s, msg as NavMessage);
      break;
    case 'CHAT':
      // Чат — без гейта detached: соло-зритель тоже видит сообщения комнаты.
      onRemoteChat(s, msg as ChatMessage);
      break;
    case 'SNAPSHOT_REQ':
      void pushSnapshot(s, msg as SnapshotReqMessage);
      break;
    case 'REQUEST_CONTROL': {
      // Сервер релеит его ТОЛЬКО host'у, так что amHost() держится; гейт — defense-in-depth (RB5).
      const req = msg as RequestControlMessage;
      if (amHost(s) && req.from != null) pushControlRequest(s, req.from);
      break;
    }
    // JOIN/CONTROL/MODE/PING — server→client их не шлёт; игнорируем.
  }
}

/** Retry only the exact original envelope; duplicate IDs are idempotent server-side. */
export function checkCommandReceipts(s:Session):void {
  if(!s.connected||s.protocolVersion!==2)return;
  for(const [id,p] of s.pendingCommands){
    if(Date.now()-p.sentAt<2500)continue;
    if (p.attempts >= 3) {
      settleCommand(s, id);
      recordDiagnostic(s, p.type, 'ack-timeout');
      if (p.type !== 'CHAT') notifyEvent(s, 'commandUnconfirmed');
      continue;
    }
    try{s.ws?.send(p.data);p.sentAt=Date.now();p.attempts++;}catch{settleCommand(s, id);}
  }
}
