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
  BufferMessage,
  BeatMessage,
  AdMessage,
  NavMessage,
  ChatMessage,
  SnapshotReqMessage,
  RosterMessage,
  RequestControlMessage,
} from '../shared/protocol';
import {
  type Session,
  sendWire,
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
  pushSnapshot,
} from './sync';
import { applyRemoteNav } from './nav';
import { onRemoteChat } from './chat';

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
  teardownSocket(s);
  s.deviceName = name.slice(0, 80);
  s.autoConnect = settings.autoConnect;
  s.intentionalClose = false;
  s.idleClosed = false;
  s.driftThreshold = settings.driftThreshold;
  s.room = useRoom;
  s.serverUrl = useServer;
  if (approvedPageUrl !== undefined) {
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
    const openTimeout = setTimeout(() => {
      if (s.ws === ws && !s.connected) onSocketDown(s);
    }, 12000);

    // Zombie-gate: события устаревшего сокета (заменённого в connect/реконнекте) НЕ
    // должны трогать сессию, кормить onWire или планировать реконнект. Иначе поздний
    // close старого сокета обнулит s.ws нового → «сокет-зомби» (приём жив, отправка мертва).
    ws.addEventListener('open', () => {
      if (s.ws !== ws) return;
      clearTimeout(openTimeout);
      s.connected = true;
      s.connectionState = 'connected';
      s.error = undefined;
      s.lastRecvAt = Date.now();
      s.lastActivityAt = Date.now(); // отсчёт простоя идёт от подключения, даже без единого события
      s.reconnectAttempt = 0; // успешное соединение сбрасывает backoff
      sendWire(s, { type: 'JOIN', room: useRoom, name: s.deviceName });
      if (s.detached) sendWire(s, { type: 'MODE', detached: true }); // соло переживает реконнект
      browser.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 }); // keepalive; браузер клампит к минимуму (Chrome ~30с, FF ~60с)
      notifyEvent(s, `Подключено к комнате «${useRoom}»`);
      notifyPopup(s);
    });
    ws.addEventListener('message', (evt) => { if (s.ws === ws) onWire(s, evt.data); });
    ws.addEventListener('close', (event) => {
      clearTimeout(openTimeout);
      if (s.ws !== ws) return;
      if (event.code === 1013 && event.reason === 'room full') {
        // Capacity requires a deliberate retry; timer/alarm retries cannot make room.
        s.connectEpoch++;
        s.intentionalClose = true;
        cancelReconnect(s);
        teardownSocket(s);
        s.connectionState = 'error';
        s.error = 'ROOM_FULL';
        notifyEvent(s, 'ROOM_FULL');
        notifyPopup(s);
        return;
      }
      onSocketDown(s);
    });
    ws.addEventListener('error', () => { clearTimeout(openTimeout); if (s.ws === ws) onSocketDown(s); });

    return { ok: true };
  } catch (e) {
    teardownSocket(s);
    return fail('CONNECT_FAILED');
  }
}

/** Пользователь отключил вкладку: реконнекта нет, backoff сброшен, сокет снят. */
export function disconnect(s: Session): void {
  s.connectEpoch++;
  s.intentionalClose = true;
  cancelReconnect(s);
  teardownSocket(s);
}

/** Снять текущий сокет и связанное состояние сессии. НЕ трогает backoff/intentionalClose. */
function teardownSocket(s: Session): void {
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
  clearBlocks(s); // сброс per-peer блоков + гашение баннера
  notifyPopup(s);
}

/** Сокет упал (close/error/watchdog): снимаем и, если уместно, реконнектим. */
function onSocketDown(s: Session): void {
  if (!s.intentionalClose) notifyEvent(s, 'Соединение потеряно — переподключаюсь…');
  teardownSocket(s);
  scheduleReconnect(s);
  if (!s.intentionalClose) {
    s.connectionState = s.autoConnect ? 'reconnecting' : 'error';
    s.error = 'CONNECTION_LOST';
    notifyPopup(s);
  }
}

function scheduleReconnect(s: Session): void {
  if (s.intentionalClose || !s.autoConnect || !s.room) return;
  // Персистентный фолбэк: alarm переживает выгрузку service worker и разбудит нас, даже
  // если быстрый setTimeout ниже будет потерян (MV3 НЕ продлевает жизнь SW ради pending
  // setTimeout). Идемпотентно; период браузер клампит к минимуму (~30с). Снимается на
  // успешном open, при disconnect и когда reconnectDecision → 'clear'.
  browser.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
  if (s.reconnectTimer != null) return;
  const delay = computeBackoff(s.reconnectAttempt);
  s.reconnectAttempt++;
  s.reconnectTimer = setTimeout(() => {
    s.reconnectTimer = null;
    void connect(s, s.room);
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
  const decision = reconnectDecision({
    intentionalClose: s.intentionalClose,
    autoConnect: s.autoConnect,
    room: s.room,
    connected: s.connected,
    timerPending: s.reconnectTimer != null,
    idleClosed: s.idleClosed,
  });
  if (decision === 'wait') return;      // SW жив, setTimeout дожмёт сам
  if (decision === 'connect') void connect(s, s.room); // connect() сам снимет полу-открытый сокет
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

/** Диспетчер входящих WS-сообщений сессии. Валидируем общим parseWire (тем же, что сервер). */
function onWire(s: Session, raw: unknown): void {
  const msg = parseWire(raw);
  if (!msg) return; // мусор/невалидная форма — игнорируем
  s.lastRecvAt = Date.now();

  switch (msg.type) {
    case 'ROSTER':
      applyRoster(s, msg as RosterMessage);
      break;
    case 'STATE':
      applyRemoteState(s, msg as StateMessage);
      break;
    case 'BUFFER':
      onRemoteBuffer(s, msg as BufferMessage);
      break;
    case 'AD':
      onRemoteAd(s, msg as AdMessage);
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
