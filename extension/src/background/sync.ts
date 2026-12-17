// Синхронизация плеера: локальные события → STATE (с гейтингом прав и detach),
// применение удалённых команд, снапшоты (SNAPSHOT_REQ / STATE.to), дрейф (BEAT),
// релей буфера/рекламы, гашение эха. Roster-based, адаптивный контроль (Фаза A).

import browser from '../shared/browser';
import { countLivePeers } from '../shared/protocol';
import type {
  PlayerAction,
  StateMessage,
  BufferMessage,
  BeatMessage,
  AdMessage,
  SnapshotReqMessage,
} from '../shared/protocol';
import type {
  PlayerEventMsg,
  BufferingMsg,
  BeatMsg,
  AdMsg,
  PlayerSnapshot,
  RuntimeMessage,
} from '../shared/messages';
import {
  type Session,
  sendWire,
  amHost,
  amController,
  noteActivity,
  ECHO_EPSILON,
  EXPECTED_NAV_TTL_MS,
  peerName,
} from './state';
import { activePlayerFrame, activePlayerSource } from './presence';
import {
  notifyEvent,
  notePeerPaused,
  notePeerBuffer,
  notePeerAd,
  clearPeerPausedFlags,
} from './roster';

// ── Чистые функции (unit-testable) ───────────────────────────────────────────

/** Анти-эхо: совпадает ли действие с тем, что мы только что применили из сети. */
export function isEcho(
  lastSync: { action: string; currentTime: number } | null,
  action: string,
  currentTime: number,
  epsilon: number,
): boolean {
  return (
    lastSync != null &&
    lastSync.action === action &&
    Math.abs(lastSync.currentTime - currentTime) < epsilon
  );
}

/** Можно ли транслировать локальное действие. Зеркалит серверный `canSendState`:
 *  detached → нет; pause → всегда; комната ≤2 → симметрично всем; ≥3 → только контроллер. */
export function canEmit(
  action: PlayerAction,
  opts: { amController: boolean; detached: boolean; size: number },
): boolean {
  if (opts.detached) return false;
  if (action === 'pause') return true;
  if (opts.size <= 2) return true;
  return opts.amController;
}

/** Идёт ли синхро-навигация (страница Фаза 2 / серия-озвучка Фаза 3): в этом окне входящие
 *  STATE/BEAT адресованы СТАРОМУ контенту (наш плеер ещё на прежней странице/серии) — их
 *  применение дёрнуло бы позицию. Свежие придут после готовности нового плеера (video-ready
 *  → resync Фазы 1). Общая точка для applyRemoteState и onRemoteBeat. */
export function isSyncNavigating(p: {
  expectedNav: string | null;
  expectedNavAt: number;
  expectedSig: string | null;
  expectedSigAt: number;
  now: number;
  ttl: number;
}): boolean {
  return (
    (p.expectedNav != null && p.now - p.expectedNavAt < p.ttl) ||
    (p.expectedSig != null && p.now - p.expectedSigAt < p.ttl)
  );
}

/** Сессионная обёртка над isSyncNavigating (текущее время + общий TTL). */
export function navigating(s: Session): boolean {
  return !!s.navTransition || isSyncNavigating({
    expectedNav: s.expectedNav,
    expectedNavAt: s.expectedNavAt,
    expectedSig: s.expectedSig,
    expectedSigAt: s.expectedSigAt,
    now: Date.now(),
    ttl: EXPECTED_NAV_TTL_MS,
  });
}

/** Cold-start (Фаза 1): в какой фрейм слать get-snapshot. Активный, если он реально
 *  держит видео; иначе первый фрейм с видео; иначе — активный (пусть промахнётся, чем
 *  ничего). Фиксит гонку frameId=0 до первого player-event хоста (снимок с фрейма без видео). */
export function pickSnapshotFrame(activeFrameId: number, framesWithVideo: number[]): number {
  if (framesWithVideo.includes(activeFrameId)) return activeFrameId;
  if (framesWithVideo.length > 0) return framesWithVideo[0];
  return activeFrameId;
}

/** Fix 2 (эхо-ссылка): слать ли NAV в направленном снапшоте новичку. Не шлём, если у
 *  ХОСТА самого активен переход (expected жив по TTL) — его baseline может быть устаревшим,
 *  и снапшот отразил бы старый url/sig обратно (→ откат инициатора / лишний reload). Пустое
 *  значение (нет своей страницы/серии) тоже не шлём. Общая для scope page/player. */
export function shouldPushNavInSnapshot(p: {
  value: string;
  expected: string | null;
  expectedAt: number;
  now: number;
  ttl: number;
}): boolean {
  if (!p.value) return false;
  if (p.expected != null && p.now - p.expectedAt < p.ttl) return false;
  return true;
}

/** Cold-start (Фаза 1): слать ли resync (MODE{detached:false}) при готовности <video>.
 *  Только не-host и не-detached (нельзя выдёргивать из соло), с собственным троттлингом. */
export function readyResyncDecision(p: {
  connected: boolean;
  detached: boolean;
  amHost: boolean;
  now: number;
  lastAt: number;
  throttleMs: number;
}): boolean {
  if (!p.connected || p.detached || p.amHost) return false;
  return p.now - p.lastAt >= p.throttleMs;
}

// noteActivity живёт в state.ts (общая точка для sync.ts и nav.ts) — сбрасывает таймер
// авто-дисконнекта по простою. PING/roster активностью НЕ считаются.

// ── Активный фрейм ────────────────────────────────────────────────────────────

/** Отправить сообщение content-скрипту активного (плеерного) фрейма вкладки сессии. */
export function sendToActiveFrame(s: Session, msg: RuntimeMessage): void {
  const source = activePlayerSource(s);
  if ((msg.kind === 'apply' || msg.kind === 'sync-time' || msg.kind === 'room-hold') && source) {
    msg = { ...msg, sourceToken: source.token };
  }
  browser.tabs
    .sendMessage(s.tabId, msg.kind==='apply'&&s.protocolVersion===2?{...msg,epoch:s.serverEpoch,generation:s.generation}:msg,
      { frameId: activePlayerFrame(s) })
    .catch(() => { /* фрейм мог исчезнуть */ });
}

// ── Локальные события плеера → сеть ───────────────────────────────────────────

export function onPlayerEvent(s: Session, msg: PlayerEventMsg, frameId: number): void {
  if(navigating(s))return;
  const selected = activePlayerFrame(s);
  const selectsFrame = msg.action === 'play' || msg.action === 'seek';
  if (frameId !== selected && (!selectsFrame || activePlayerSource(s) || s.wait)) return;
  noteActivity(s); // локальное действие (в т.ч. пауза) сбрасывает таймер простоя

  // Content consumes the exact remote play/pause events. A position-only hub
  // guard cannot distinguish their echoes from a user's next toggle at the same
  // position, and could discard it indefinitely after a remote pause.
  if (msg.action === 'play' || msg.action === 'pause') {
    s.lastSync = null;
  } else if (isEcho(s.lastSync, msg.action, msg.currentTime, ECHO_EPSILON)) {
    s.lastSync = null;
    return;
  }

  s.frameId = frameId;
  if (!canEmit(msg.action, {
    amController: amController(s),
    detached: s.detached,
    size: countLivePeers(s.roster.values()),
  })) {
    // ⚠️ Критично для ≥3: действие НЕ ушло в сеть, но локальный плеер его уже выполнил —
    // наш просмотр «форкнулся» от комнаты (играем, пока все стоят / уехали по перемотке).
    // Молча бросить нельзя (это разваливало синхрон у троих) — просим у сервера снапшот
    // хоста и откатываемся к общему состоянию. Detach не трогаем — там расход намеренный.
    if (!s.detached) requestGateResync(s);
    return;
  }

  const wire: StateMessage = {
    type: 'STATE',
    action: msg.action,
    currentTime: msg.currentTime,
    rate: msg.rate,
    paused: msg.paused,
    ts: Date.now(),
  };
  sendWire(s, wire);

  // last-writer: наше play/pause снимает «зависшую» паузу партнёра в баннере.
  // ТОЛЬКО для play/pause — seek/rate не отражают намерение паузы (минорфикс #2).
  if (msg.action === 'play' || msg.action === 'pause') clearPeerPausedFlags(s);
}

export function onBuffering(s: Session, msg: BufferingMsg, frameId: number): void {
  if (navigating(s) || frameId !== activePlayerFrame(s)) return;
  if (s.detached) return;
  const wire: BufferMessage = {
    type: 'BUFFER',
    buffering: msg.buffering,
    currentTime: msg.currentTime,
    ts: Date.now(),
  };
  sendWire(s, wire);
}

export function onBeat(s: Session, msg: BeatMsg, frameId: number): void {
  if (navigating(s) || frameId !== activePlayerFrame(s)) return;
  noteActivity(s); // beat приходит ТОЛЬКО при воспроизведении → мы активно смотрим
  // BEAT шлёт ТОЛЬКО host (опорный клиент дрейфа). Не host / detached — молчим.
  if (s.detached || !amHost(s)) return;
  const wire: BeatMessage = {
    type: 'BEAT',
    currentTime: msg.currentTime,
    playing: msg.playing,
    ts: Date.now(),
  };
  sendWire(s, wire);
}

export function onAd(s: Session, msg: AdMsg, frameId: number): void {
  if (navigating(s) || frameId !== activePlayerFrame(s)) return;
  if (s.detached) return;
  const wire: AdMessage = { type: 'AD', ad: msg.ad, ts: Date.now() };
  sendWire(s, wire);
  notifyEvent(s, msg.ad ? 'У вас реклама — партнёр ждёт' : 'Ваша реклама закончилась');
}

// Не чаще раза в 3с: серия seek/ratechange от одного жеста не должна спамить хоста.
const GATE_RESYNC_THROTTLE_MS = 3000;
// Cold-start: троттлинг resync по готовности <video> (смена качества дёргает событие часто).
const READY_RESYNC_THROTTLE_MS = 3000;

/** A ready report from the selected player can trigger a directed room snapshot. */
export function onVideoReady(s: Session, frameId: number): void {
  if (navigating(s) || frameId !== activePlayerFrame(s)) return;
  requestReadySnapshot(s);
}

export function requestReadySnapshot(s: Session, force = false): void {
  if (!readyResyncDecision({
    connected: s.connected,
    detached: s.detached,
    amHost: amHost(s),
    now: Date.now(),
    lastAt: s.lastReadyResyncAt,
    throttleMs: force ? 0 : READY_RESYNC_THROTTLE_MS,
  })) return;
  s.lastReadyResyncAt = Date.now();
  sendWire(s, { type: 'MODE', detached: false });
}

/** Заблокированное гейтом действие уже исполнилось локально → вернуть себя к состоянию
 *  комнаты. MODE{detached:false} на сервере (уже задеплоенном) идемпотентен и триггерит
 *  SNAPSHOT_REQ хосту → нам прилетит направленный STATE — тот же механизм, что синк при
 *  входе. Плюс объясняем пользователю, почему его play/seek «не сработал». */
export function requestGateResync(s: Session): void {
  const now = Date.now();
  if (now - s.lastGateResyncAt < GATE_RESYNC_THROTTLE_MS) return;
  s.lastGateResyncAt = now;
  sendWire(s, { type: 'MODE', detached: false });
  notifyEvent(s, 'Управляет хост — плеер выровнен по комнате. Право можно получить кнопкой «Запросить управление»');
}

// ── Удалённые сообщения → плеер ──────────────────────────────────────────────

export function applyRemoteState(s: Session, state: StateMessage): void {
  noteActivity(s); // партнёр действует → комната активна, простой сбрасываем даже в соло
  if (s.detached) return; // соло: смотрим независимо, чужое не применяем
  if (state.to != null && state.to !== s.myConnId) return; // чужой направленный снапшот
  // Playback waits for the destination player. The source confirmation requests a fresh snapshot.
  if (navigating(s)) return;

  s.lastSync = { action: state.action, currentTime: state.currentTime };
  sendToActiveFrame(s, {
    kind: 'apply',
    action: state.action,
    currentTime: state.currentTime,
    rate: state.rate,
    applyRate: state.to != null,
    paused: state.paused,
  });
  notifyEvent(s, partnerActionText(s, state));
  notePeerPaused(s, state.from, state.paused);
}

export function onRemoteBuffer(s: Session, msg: BufferMessage): void {
  if (s.detached) return;
  if (!navigating(s)) sendToActiveFrame(s, { kind: 'buffer-control', buffering: msg.buffering });
  notePeerBuffer(s, msg.from, msg.buffering);
}

export function onRemoteAd(s: Session, msg: AdMessage): void {
  if (s.detached) return;
  if (!navigating(s)) sendToActiveFrame(s, { kind: 'ad-control', ad: msg.ad });
  const who = peerName(s, msg.from);
  notifyEvent(s, msg.ad ? `${who} смотрит рекламу — ждём` : 'Реклама у партнёра закончилась');
  notePeerAd(s, msg.from, msg.ad);
}

export function clearLegacyPlaybackHold(s: Session): void {
  sendToActiveFrame(s, { kind: 'buffer-control', buffering: false });
  sendToActiveFrame(s, { kind: 'ad-control', ad: false });
}

export function onRemoteBeat(s: Session, msg: BeatMessage): void {
  noteActivity(s); // входящий BEAT = партнёр играет → комната активна
  // Дрейф правит только НЕ host и НЕ detached. Host — источник, себя не корректирует.
  if (s.detached || amHost(s)) return;
  // Во время синхро-навигации (страница/серия) BEAT опорного адресован НОВОМУ контенту —
  // не даём дрейфу утянуть нашу позицию (напр. авто-переход партнёра на след. серию в 0:00,
  // пока мы ещё на старой). Свежий BEAT применится после готовности нового плеера.
  if (navigating(s)) return;
  sendToActiveFrame(s, {
    kind: 'sync-time',
    currentTime: msg.currentTime,
    ts: msg.ts,
    driftThreshold: s.driftThreshold,
  });
}

// Снимок неготового плеера ({paused:true,currentTime:0}) перемотал бы новичка в 0:00 —
// один повтор через это окно, дальше молча пропускаем (свежий STATE приедет по video-ready).
const SNAPSHOT_RETRY_MS = 1500;

/** Мы host и сервер попросил снапшот участнику `target`: спросить фрейм с видео и
 *  отправить направленный STATE{to:target}. Нет фрейма/снимка — молча пропускаем.
 *  Неготовый снимок (ready:false) отбраковываем и один раз повторяем. */
export async function pushSnapshot(s: Session, req: SnapshotReqMessage, attempt = 0): Promise<void> {
  if (!amHost(s)) return;
  if (navigating(s)) {
    if (attempt === 0) setTimeout(() => void pushSnapshot(s, req, 1), SNAPSHOT_RETRY_MS);
    return;
  }
  const now = Date.now();
  // Синхрон страницы (Фаза 2): перед позицией отдаём новичку АДРЕС страницы комнаты
  // направленным NAV — иначе он остался бы на дефолтной серии (URL плеера её не несёт).
  // Только раз (attempt===0). Fix 2: пропускаем, пока хост сам в процессе перехода
  // (expectedNav жив) — иначе отдали бы устаревший baseline (эхо-откат инициатора).
  if (attempt === 0 && shouldPushNavInSnapshot({
    value: s.pageUrl, expected: s.expectedNav, expectedAt: s.expectedNavAt, now, ttl: EXPECTED_NAV_TTL_MS,
  })) {
    sendWire(s, { type: 'NAV', scope: 'page', url: s.pageUrl, ts: now, to: req.target });
  }
  // Затем — выбор серии/сезона/озвучки (Фаза 3), чтобы новичок оказался НЕ на дефолтной
  // серии. Порядок: страница → серия → позиция. Плеер сменит источник на месте, позицию
  // добьёт resync по video-ready. Это и есть фикс «приглашённый на 1-й серии/дефолтной озвучке».
  if (attempt === 0 && shouldPushNavInSnapshot({
    value: s.mediaSig, expected: s.expectedSig, expectedAt: s.expectedSigAt, now, ttl: EXPECTED_NAV_TTL_MS,
  })) {
    sendWire(s, { type: 'NAV', scope: 'player', sig: s.mediaSig, ts: now, to: req.target });
  }
  const frameId = activePlayerFrame(s);
  const epoch=s.connectEpoch,generation=s.generation;
  try {
    const snap = (await browser.tabs.sendMessage(
      s.tabId, { kind: 'get-snapshot' }, { frameId },
    )) as PlayerSnapshot | undefined;
    if (!snap || s.connectEpoch!==epoch || s.generation!==generation || frameId !== activePlayerFrame(s) || navigating(s)) return;
    if (snap.ready === false) {
      // Плеер новичка/хоста ещё не доиграл метаданные — не шлём мусор в 0:00.
      if (attempt === 0) setTimeout(() => void pushSnapshot(s, req, 1), SNAPSHOT_RETRY_MS);
      return;
    }
    const wire: StateMessage = {
      type: 'STATE',
      action: snap.paused ? 'pause' : 'play',
      currentTime: snap.currentTime,
      rate: snap.rate,
      paused: snap.paused,
      ts: Date.now(),
      to: req.target,
    };
    sendWire(s, wire);
  } catch { /* фрейма/снимка нет — пропускаем (R4) */ }
}

// ── Тексты ───────────────────────────────────────────────────────────────────

function partnerActionText(s: Session, state: StateMessage): string {
  const who = peerName(s, state.from);
  switch (state.action) {
    case 'play': return `${who} продолжил(а) воспроизведение`;
    case 'pause': return `${who} поставил(а) на паузу`;
    case 'seek': return `${who} перемотал(а) на ${fmtTime(state.currentTime)}`;
    case 'rate': return `${who} изменил(а) скорость ×${state.rate ?? 1}`;
  }
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const base = `${mm}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${base}` : base;
}
