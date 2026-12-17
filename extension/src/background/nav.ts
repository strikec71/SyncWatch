// Синхрон идентичности контента (Фаза 2): URL страницы вкладки в пределах комнаты.
// Аниме-/видео-сайты меняют серию сменой адреса (напр. jut.su) — а протокол синхрона
// command-only и «идентичности контента» не знает, поэтому приглашённый попадал на
// дефолтную серию. Здесь хаб ведёт baseline страницы, транслирует локальную навигацию
// партнёрам (NAV) и применяет входящую (browser.tabs.update). Ядро — чистые функции.
//
// Инварианты (см. CLAUDE.md, раздел «Синхрон контента»):
//  • ПЕРВЫЙ репорт НИКОГДА не транслируем (baseline==='') — иначе /join-приглашённый
//    уволок бы всю комнату на страницу /join.
//  • Перекрёстные NAV разбираем по host-приоритету, НИКОГДА по ts (кросс-машинные часы
//    рассинхронны — тот же запрет, что в коррекции дрейфа).
//  • Пока навигируемся (expectedNav) — входящий STATE дропаем (адресован старому документу).

import browser from '../shared/browser';
import { normalizeNavigationUrl } from '../shared/security';
import type { NavMessage } from '../shared/protocol';
import { countLivePeers } from '../shared/protocol';
import type { PlayerSnapshot, VideoReadyMsg } from '../shared/messages';
import { parseHealth } from '../shared/playback-health';
import {
  type Session,
  type NavigationTransition,
  sendWire,
  amHost,
  amController,
  peerName,
  noteActivity,
  EXPECTED_NAV_TTL_MS,
} from './state';
import { pickSnapshotFrame, requestGateResync, requestReadySnapshot } from './sync';
import { framesWithVideo, resetTabFrames } from './presence';
import { notifyEvent } from './roster';
import { updatePlayerHealth } from './diagnostics';

// Окно разбора перекрёстных навигаций: если МЫ сами отправили NAV не дольше этого назад,
// а тут прилетает встречный — это гонка, решаем по host-приоритету (не по времени).
const NAV_CONFLICT_WINDOW_MS = 4000;

// ── Чистые функции (unit-testable) ───────────────────────────────────────────

/** Shared privacy policy: safe public HTTPS identities, retaining only known video query keys. */
export const normalizeSyncUrl = normalizeNavigationUrl;

/** Leaving the approved site suspends navigation instead of exporting the new site's address. */
function suspendNavigation(s: Session): void {
  s.initialRoomNavUntil = 0;
  s.navSuspended = true;
  s.pageUrl = '';
  s.expectedNav = null;
  s.expectedSig = null;
  s.navTransition = undefined;
  s.navSource = undefined;
}

/** Pause an in-flight transition while Solo or disconnected, and allow the next NAV to retry it. */
export function interruptNavigation(s: Session): void {
  const transition = s.navTransition;
  if (transition?.kind === 'player') {
    transition.failed = true;
    transition.cancelled = true;
    void browser.tabs.sendMessage(s.tabId, { kind: 'media-cancel' }, { frameId: transition.frameId }).catch(() => {});
  }
}

function watchNavigation(s: Session, transition: NavigationTransition): void {
  setTimeout(() => {
    if (s.navTransition !== transition || transition.failed || s.detached || !s.connected) return;
    transition.failed = true;
    notifyEvent(s, 'syncNavigationPaused');
  }, EXPECTED_NAV_TTL_MS);
}
function approvedPage(s: Session, raw: unknown): string | null {
  const page = normalizeSyncUrl(raw);
  return page && s.approvedOrigin !== '' && new URL(page).origin === s.approvedOrigin ? page : null;
}

export type NavReportDecision =
  | 'set-baseline'      // просто запомнить как baseline (НЕ транслировать)
  | 'confirm-expected'  // мы доехали до ожидаемой навигации — снять expectedNav, запомнить
  | 'ignore'            // reported === baseline — ничего не делаем
  | 'gate-blocked'      // навигировали, но прав нет (≥3, не контроллер) — выровнять
  | 'absorb'            // промежуточный репорт ВО ВРЕМЯ применения чужого NAV — молча гасим (player-scope)
  | 'broadcast';        // легитимная локальная навигация — транслировать партнёрам

/** Решение по локальному репорту URL/подписи. Порядок ветвей важен:
 *  detached и пустой baseline перехватываем ДО трансляции (см. инварианты в шапке).
 *  `absorbMidNav` (ТОЛЬКО player-scope): пока применяем чужой выбор (expected живой), любой
 *  несовпадающий промежуточный репорт — шум перестройки списков, а не действие юзера → 'absorb'
 *  (не транслируем, baseline/expected не трогаем; ретраи применения ещё могут доехать до expected).
 *  page-scope (absorbMidNav=false) сохраняет last-writer: мид-нав репорт там — реальный переход/редирект. */
export function onNavReportDecision(p: {
  reported: string;
  baseline: string;
  expected: string | null; // null, если expected отсутствует ИЛИ протух по TTL
  detached: boolean;
  canNav: boolean;
  absorbMidNav: boolean;
}): NavReportDecision {
  if (p.detached) return 'set-baseline';           // соло: следим за своей страницей молча
  if (p.baseline === '') return 'set-baseline';    // ПЕРВЫЙ репорт не транслируем (кейс /join)
  if (p.expected !== null && p.reported === p.expected) return 'confirm-expected';
  if (p.absorbMidNav && p.expected !== null) return 'absorb'; // мид-применение: гасим шум перестройки
  if (p.reported === p.baseline) return 'ignore';  // мы уже на этой странице
  return p.canNav ? 'broadcast' : 'gate-blocked';
}

/** Решение по входящему NAV партнёра. Конфликт (мы сами только что навигировали) решаем
 *  host-приоритетом — НИКОГДА по ts. Направленный снапшот (to) прилетает from=host и
 *  sentOwnNavAt≈0 у новичка → просто navigate.
 *  Fix 3 (эхо-ссылка): направленный NAV с url, который МЫ только что ПОКИНУЛИ (`leftUrl`),
 *  в окне после ухода — это отставший baseline хоста, отражённый обратно снапшотом; игнор,
 *  иначе инициатор откатывается на страницу, с которой сам ушёл. Только для направленных
 *  (`directed`): широковещательный старый NAV от хоста (реальный откат комнаты) — применяем. */
export function onIncomingNavDecision(p: {
  url: string;
  baseline: string;
  detached: boolean;
  amHost: boolean;
  fromHost: boolean;
  sentOwnNavAt: number;
  now: number;
  conflictWindowMs: number;
  directed: boolean;
  leftUrl: string;
  leftAt: number;
  leftWindowMs: number;
}): 'navigate' | 'ignore' {
  if (p.detached) return 'ignore';           // соло не следует за комнатой
  if (p.url === p.baseline) return 'ignore'; // уже там
  if (p.directed && p.leftUrl !== '' && p.url === p.leftUrl && p.now - p.leftAt < p.leftWindowMs) {
    return 'ignore'; // эхо нашего же ухода — не откатываемся на покинутую страницу
  }
  const conflict = p.sentOwnNavAt > 0 && p.now - p.sentOwnNavAt < p.conflictWindowMs;
  if (conflict) {
    // Оба навигировали ~одновременно — детерминированный победитель host.
    if (p.amHost) return 'ignore';           // мы host: наша страница авторитетна
    return p.fromHost ? 'navigate' : 'ignore'; // партнёр host → следуем; иначе не дёргаемся
  }
  return 'navigate';
}

// ── Хендлеры хаба ─────────────────────────────────────────────────────────────

/** expectedNav с учётом TTL (протухший → null). */
function liveExpected(s: Session, now: number): string | null {
  return s.expectedNav && now - s.expectedNavAt < EXPECTED_NAV_TTL_MS ? s.expectedNav : null;
}

function confirmReadySource(s: Session, frameId: number, token: string, documentToken: string): void {
  if (s.navTransition?.kind === 'page') s.expectedNav = null;
  const source = { frameId, token, documentToken, epoch: s.serverEpoch, generation: s.generation };
  s.navSource = source;
  s.navTransition = undefined;
  s.frameId = frameId;
  s.lastSync = null;
  if (s.wait && s.wait.deadline > Date.now()) {
    void browser.tabs.sendMessage(s.tabId, {
      kind: 'room-hold', active: true, paused: s.wait.paused, sourceToken: token,
    }, { frameId }).catch(() => {});
  }
  if (s.protocolVersion === 2) {
    void browser.tabs.sendMessage(s.tabId, { kind: 'player-health', health: s.health }, { frameId })
      .then(raw => {
        const health = parseHealth(raw);
        if (health && s.navSource === source && s.connected && s.serverEpoch === source.epoch &&
            s.generation === source.generation && s.navSource.token === token) updatePlayerHealth(s, health, frameId);
      }).catch(() => {});
  }
  requestReadySnapshot(s, true);
}

/** The top-frame report precedes this probe, so the responding player belongs to the target document. */
async function probePagePlayer(s: Session): Promise<void> {
  const transition = s.navTransition;
  if (transition?.kind !== 'page' || s.detached || !transition.documentConfirmed || transition.probing) return;
  transition.probing = true;
  const frameId = pickSnapshotFrame(s.frameId, framesWithVideo(s.tabId));
  const epoch = s.connectEpoch;
  const generation = s.generation;
  try {
    const snapshot = await browser.tabs.sendMessage(s.tabId, { kind: 'get-snapshot' }, { frameId }) as PlayerSnapshot | undefined;
    if (s.connected && !s.detached && s.connectEpoch === epoch && s.generation === generation && s.navTransition === transition &&
        snapshot?.ready && snapshot.sourceToken && snapshot.documentToken) {
      s.mediaSig = snapshot.mediaSig ?? '';
      s.mediaSigFrame = snapshot.mediaSig ? frameId : undefined;
      confirmReadySource(s, frameId, snapshot.sourceToken, snapshot.documentToken);
    }
  } catch {
    // The new player may still be loading. Its readiness or the next page report will retry.
  } finally {
    transition.probing = false;
  }
}

export function onNavigationVideoReady(s: Session, msg: VideoReadyMsg, frameId: number): void {
  const transition = s.navTransition;
  if (transition?.kind === 'page') { void probePagePlayer(s); return; }
  if (transition?.kind !== 'player' || transition.cancelled || s.detached || transition.frameId !== frameId ||
      transition.id !== msg.navigationId || !msg.sourceToken || !msg.documentToken ||
      (s.protocolVersion === 2 && (msg.mediaEpoch !== s.serverEpoch || msg.mediaGeneration !== s.generation))) return;
  s.mediaSig = transition.sig;
  s.expectedSig = null;
  noteActivity(s);
  confirmReadySource(s, frameId, msg.sourceToken, msg.documentToken);
}

/** Верхний фрейм отрепортил URL вкладки → решаем и (если нужно) транслируем/выравниваем. */
export function onNavReport(s: Session, rawUrl: string, documentToken?: string): void {
  const url = approvedPage(s, rawUrl);
  const transition = s.navTransition;
  if (transition?.kind === 'page') {
    if (s.expectedNav !== transition.url || url !== transition.url || !documentToken ||
        documentToken === transition.previousDocument) return;
    transition.documentConfirmed = true;
    transition.failed = false;
    s.pageDocument = documentToken;
    s.pageUrl = transition.url;
    if (s.navFromName) {
      notifyEvent(s, `Перешли на страницу комнаты вслед за ${s.navFromName}`);
      s.navFromName = '';
    }
    noteActivity(s);
    void probePagePlayer(s);
    return;
  }
  if (url === null) { suspendNavigation(s); return; }
  s.pageDocument = documentToken;
  s.navSuspended = false;
  const now = Date.now();
  const decision = onNavReportDecision({
    reported: url,
    baseline: s.pageUrl,
    expected: liveExpected(s, now),
    detached: s.detached,
    canNav: canNavigate(s),
    absorbMidNav: false, // page-scope: мид-нав репорт = реальный переход юзера/редирект (last-writer)
  });

  switch (decision) {
    case 'set-baseline':
      s.pageUrl = url;
      return;
    case 'absorb':
      return; // page-scope 'absorb' не возвращает (absorbMidNav=false) — ветка для полноты switch

    case 'confirm-expected':
      s.pageUrl = url;
      s.expectedNav = null; // доехали — луп-гард снят, STATE снова применяется
      noteActivity(s);      // марафон сериала: переход серии ≠ простой
      // Тост «переходим…» погиб с прошлым документом (reload) — досылаем свежий уже здесь.
      notifyEvent(s, s.navFromName
        ? `Перешли на страницу комнаты вслед за ${s.navFromName}`
        : 'Перешли на страницу комнаты');
      s.navFromName = '';
      return;
    case 'ignore':
      return;
    case 'gate-blocked':
      // Мы (≥3, не контроллер) кликнули серию — вкладка уже ушла. NAV не шлём, но просим
      // выравнивание: SNAPSHOT_REQ хосту → направленные NAV+STATE вернут нас на страницу комнаты.
      requestGateResync(s);
      return;
    case 'broadcast':
      s.initialRoomNavUntil = 0;
      s.lastLeftUrl = s.pageUrl; // покинутый URL — против эхо-отката снапшотом (Fix 3)
      s.lastLeftAt = now;
      s.pageUrl = url;
      s.lastNavSentAt = now;
      noteActivity(s);
      sendWire(s, { type: 'NAV', scope: 'page', url, ts: now });
      return;
  }
}

// ── Синхрон серии/озвучки внутри плеера (Фаза 3, scope:'player') ───────────────
// Переиспользуем ту же машину решений (onNavReportDecision/onIncomingNavDecision) над
// АБСТРАКТНЫМИ строками-подписями: baseline=mediaSig, expected=expectedSig. Отдельные
// поля/окно (lastSigSentAt), чтобы смена страницы и смена серии не глушили друг друга.

/** Фрейм плеера отрепортил текущий выбор серии/сезона/озвучки → решаем и транслируем. */
export function onMediaSig(s: Session, sig: string, frameId = s.frameId): void {
  if (s.navSuspended || !s.approvedOrigin) return;
  if (s.navTransition) return;
  s.mediaSigFrame = frameId;
  const now = Date.now();
  const expected = s.expectedSig && now - s.expectedSigAt < EXPECTED_NAV_TTL_MS ? s.expectedSig : null;
  const decision = onNavReportDecision({
    reported: sig,
    baseline: s.mediaSig,
    expected,
    detached: s.detached,
    canNav: canNavigate(s),
    absorbMidNav: true, // player-scope: гасим промежуточные репорты пока применяем чужой выбор
  });
  switch (decision) {
    case 'set-baseline':
      s.mediaSig = sig;
      return;
    case 'confirm-expected':
      s.mediaSig = sig;
      s.expectedSig = null;
      noteActivity(s);
      return;
    case 'absorb':
      return; // применение ещё идёт (перестройка списков серий/озвучек) — не шумим NAV
    case 'ignore':
      return;
    case 'gate-blocked':
      requestGateResync(s); // ≥3 без контроля переключил серию — вернём к выбору комнаты
      return;
    case 'broadcast':
      s.mediaSig = sig;
      s.lastSigSentAt = now;
      noteActivity(s);
      sendWire(s, { type: 'NAV', scope: 'player', sig, ts: now });
      return;
  }
}

/** Select in the site's player, then wait for a matching ready source before syncing. */
async function applyRemoteMediaNav(s: Session, msg: NavMessage): Promise<void> {
  if (s.navSuspended || !s.approvedOrigin) return;
  if (msg.sig === undefined) return;
  const sig = msg.sig;
  const transition = s.navTransition;
  if (transition?.kind === 'player' && transition.sig === sig &&
      transition.generation === s.generation && !transition.failed) return;
  noteActivity(s);
  const decision = onIncomingNavDecision({
    url: sig,
    baseline: s.navTransition?.kind === 'player' ? '' : s.mediaSig,
    detached: s.detached,
    amHost: amHost(s),
    fromHost: msg.from != null && s.roster.get(msg.from)?.isHost === true,
    sentOwnNavAt: s.lastSigSentAt,
    now: Date.now(),
    conflictWindowMs: NAV_CONFLICT_WINDOW_MS,
    // Fix 3 не применяется к player-scope (нет reload вкладки) — покинутый url не ведём.
    directed: msg.to != null,
    leftUrl: '',
    leftAt: 0,
    leftWindowMs: EXPECTED_NAV_TTL_MS,
  });
  if (decision === 'ignore') return;
  const frameId = s.mediaSigFrame ?? pickSnapshotFrame(s.frameId, framesWithVideo(s.tabId));
  const id = crypto.randomUUID();
  const generation = s.generation;
  const next = { kind: 'player' as const, sig, id, frameId, generation };
  s.navTransition = next;
  watchNavigation(s, next);
  s.navSource = undefined;
  s.expectedSig = sig;
  s.expectedSigAt = Date.now();
  const epoch = s.connectEpoch;
  try {
    const tab = await browser.tabs.get(s.tabId);
    if (s.connectEpoch !== epoch || s.generation !== generation || s.navTransition !== next ||
        !s.connected || s.intentionalClose || s.detached) return;
    if (!approvedPage(s, tab.url)) {
      suspendNavigation(s);
      return;
    }
  } catch {
    onMediaApplyFailed(s, null, id, frameId);
    return;
  }
  notifyEvent(s, `${peerName(s, msg.from)} переключил(а) серию/озвучку — синхронизируем`);
  void browser.tabs.sendMessage(s.tabId, {
    kind: 'media-apply', sig, navigationId: id, epoch: s.serverEpoch, generation: s.generation,
  }, { frameId })
    .catch(() => onMediaApplyFailed(s, null, id, frameId));
}

/** Решение по сигналу «применить выбор партнёра не удалось» (чистое, тестируемое).
 *  Принимаем ТОЛЬКО пока expectedSig живой (иначе поздний/мусорный сигнал) → 'adopt'; иначе 'ignore'. */
export function onApplyFailedDecision(p: {
  expected: string | null;
  expectedAt: number;
  now: number;
  ttl: number;
}): 'adopt' | 'ignore' {
  return p.expected != null && p.now - p.expectedAt < p.ttl ? 'adopt' : 'ignore';
}

/** A failed selection can be retried. Playback remains gated until a source is confirmed. */
export function onMediaApplyFailed(s: Session, actualSig: string | null, navigationId?: string, frameId?: number): void {
  if (s.navTransition?.kind === 'player') {
    if (s.navTransition.id !== navigationId || s.navTransition.frameId !== frameId) return;
    s.navTransition.failed = true;
    if (actualSig) s.mediaSig = actualSig;
    notifyEvent(s, 'syncNavigationPaused');
    return;
  }
  if (navigationId !== undefined) return;
  const decision = onApplyFailedDecision({
    expected: s.expectedSig,
    expectedAt: s.expectedSigAt,
    now: Date.now(),
    ttl: EXPECTED_NAV_TTL_MS,
  });
  if (decision === 'ignore') return;
  s.expectedSig = null;                 // луп-гард снят: STATE/BEAT снова применяются немедленно
  if (actualSig) s.mediaSig = actualSig; // baseline = наш реальный выбор (не чужой, которого нет)
  notifyEvent(s, 'Не удалось переключить серию/озвучку за партнёром — такой опции нет в вашем плеере, остаёмся на текущей');
}

/** Входящий NAV партнёра. scope:'page' → навигация вкладки; scope:'player' → смена
 *  серии/озвучки внутри плеера. Навигируем вкладку на страницу комнаты; сбрасываем активный
 *  фрейм и анти-эхо (новый документ поднимет свои фреймы), ставим expectedNav и чистим presence.
 *  Async: перед reload сверяем РЕАЛЬНЫЙ URL вкладки (Fix 1) — если уже на нём, только baseline
 *  без перезагрузки (иначе гибнет островок у новичка, стоящего на нужной странице). */
export async function applyRemoteNav(s: Session, msg: NavMessage): Promise<void> {
  if (s.navSuspended || !s.approvedOrigin || s.detached) return;
  if (msg.scope === 'player') {
    // The fresh page snapshot will carry the selection for the new document.
    if (s.navTransition?.kind !== 'page') await applyRemoteMediaNav(s, msg);
    return;
  }
  if (msg.url === undefined) return;
  const initialHostPage = !s.detached && !amHost(s) && s.initialRoomNavUntil > Date.now() &&
    msg.to === s.myConnId && msg.from != null && s.roster.get(msg.from)?.isHost === true;
  // Joining explicitly follows the owner's initial page, even from another site.
  // Only the directed host snapshot gets this one-shot permission; subsequent NAV
  // remains pinned to the approved origin, with the usual public-HTTPS URL filter.
  const url = initialHostPage ? normalizeSyncUrl(msg.url) : approvedPage(s, msg.url);
  if (url === null) return;
  noteActivity(s);

  const now = Date.now();
  const decision = onIncomingNavDecision({
    url,
    baseline: s.navTransition?.kind === 'page'
      ? (!s.navTransition.failed && (s.navTransition.generation === s.generation || s.expectedNav === s.navTransition.url)
        ? s.navTransition.url : '')
      : s.pageUrl,
    detached: s.detached,
    amHost: amHost(s),
    fromHost: msg.from != null && s.roster.get(msg.from)?.isHost === true,
    sentOwnNavAt: s.lastNavSentAt,
    now,
    conflictWindowMs: NAV_CONFLICT_WINDOW_MS,
    directed: msg.to != null,
    leftUrl: s.lastLeftUrl,
    leftAt: s.lastLeftAt,
    leftWindowMs: EXPECTED_NAV_TTL_MS,
  });
  if (decision === 'ignore') {
    if (initialHostPage && s.pageUrl === url) s.initialRoomNavUntil = 0;
    return;
  }

  const priorTransition = s.navTransition;
  const generation = s.generation;
  const transition = {
    kind: 'page' as const, url, generation, previousDocument: s.pageDocument, documentConfirmed: false, failed: false,
  };
  const epoch = s.connectEpoch;
  s.navTransition = transition; // Close the gate before asking the browser for the tab.
  watchNavigation(s, transition);
  let actual: string | null;
  try { actual = approvedPage(s, (await browser.tabs.get(s.tabId)).url); }
  catch { transition.failed = true; return; }
  if (s.connectEpoch !== epoch || s.generation !== generation || s.navTransition !== transition ||
      !s.connected || s.intentionalClose || s.detached) return;
  if (!actual && priorTransition?.kind !== 'page') { suspendNavigation(s); return; }

  // If the tab is already there, request a replacement for the state dropped during the check.
  if (actual === url && priorTransition?.kind !== 'page') {
    s.pageUrl = url;
    s.initialRoomNavUntil = 0;
    s.navTransition = priorTransition;
    if (!priorTransition) requestReadySnapshot(s, true);
    return;
  }

  s.expectedNav = url;
  s.expectedNavAt = Date.now();
  s.pageUrl = url;
  s.navFromName = peerName(s, msg.from); // имя для тоста ПОСЛЕ reload (confirm-expected)
  s.frameId = 0;          // активный плеерный фрейм протух — новый документ переустановит
  s.lastSync = null;      // анти-эхо старого документа сбрасываем
  s.navSource = undefined;
  s.mediaSig = '';
  s.mediaSigFrame = undefined;
  s.expectedSig = null;
  resetTabFrames(s.tabId); // presence старого документа больше не действует
  notifyEvent(s, `${peerName(s, msg.from)} переключил(а) страницу — переходим…`);
  const previousOrigin = s.approvedOrigin;
  if (initialHostPage) {
    s.approvedOrigin = new URL(url).origin;
    s.initialRoomNavUntil = 0;
  }
  try {
    await browser.tabs.update(s.tabId, { url });
  } catch {
    if (s.connectEpoch !== epoch || s.navTransition !== transition) return;
    if (initialHostPage) s.approvedOrigin = previousOrigin;
    transition.failed = true;
    s.pageUrl = actual ?? ''; s.navFromName = '';
    notifyEvent(s, 'syncNavigationPaused');
  }
}

/** Клиентский гейт трансляции NAV — зеркалит серверный canNavigate (roomLogic.ts): без
 *  safety-исключения паузы. ≤2 → любой; ≥3 → только host/controller. */
function canNavigate(s: Session): boolean {
  if (countLivePeers(s.roster.values()) <= 2) return true;
  return amHost(s) || amController(s);
}
