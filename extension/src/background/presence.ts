// Агрегатор присутствия <video> по вкладке. Плеер целевых сайтов часто сидит в
// кросс-доменном iframe, а островок живёт в ВЕРХНЕМ фрейме, где видео может не быть.
// Поэтому каждый фрейм шлёт `video-presence`, а мы сводим это по вкладке и пушим
// `video-availability` в frame 0 — островок монтируется только когда видео реально есть.
//
// MV3-заметка: карты живут в памяти SW и теряются при выгрузке. Восстановление —
// периодический ре-репорт `present:true` из content-скрипта (см. player.ts) + запрос
// `query-video` при монтировании островка. Всё идемпотентно (пушим только на смену).

import browser from '../shared/browser';
import type { VideoAvailabilityMsg } from '../shared/messages';
import type { Session } from './state';

// tabId → (frameId → есть ли <video>).
const tabs = new Map<number, Map<number, boolean>>();
// tabId → последняя доступность, отправленная в frame 0 (чтобы не спамить одинаковым).
const lastPushed = new Map<number, boolean>();
// tabId → таймер дебаунса «видео пропало» (гасит мигание при подмене <video>).
const absenceTimers = new Map<number, number>();

const ABSENCE_DEBOUNCE_MS = 2000; // столько ждём перед тем, как признать «видео пропало»

/** Есть ли в этой вкладке хоть один фрейм с видео. */
export function queryVideoAvailable(tabId: number): boolean {
  const frames = tabs.get(tabId);
  if (!frames) return false;
  for (const present of frames.values()) if (present) return true;
  return false;
}

/** frameId всех фреймов вкладки, где сейчас есть <video> (для выбора фрейма снапшота). */
export function framesWithVideo(tabId: number): number[] {
  const frames = tabs.get(tabId);
  if (!frames) return [];
  const out: number[] = [];
  for (const [frameId, present] of frames) if (present) out.push(frameId);
  return out;
}

/** A confirmed navigation source owns playback for its epoch and generation. */
export function activePlayerSource(s: Session): Session['navSource'] {
  const source = s.navSource;
  return source && source.epoch === s.serverEpoch && source.generation === s.generation ? source : undefined;
}

export function activePlayerFrame(s: Session): number {
  const source = activePlayerSource(s);
  if (source) return source.frameId;
  const frames = tabs.get(s.tabId);
  if (frames?.get(s.frameId)) return s.frameId;
  return framesWithVideo(s.tabId)[0] ?? s.frameId;
}

/** Фрейм сообщил своё присутствие видео. Обновляем карту и, при смене доступности
 *  по вкладке, пушим в островок (frame 0). Появление — сразу, пропадание — с дебаунсом. */
export function onVideoPresence(tabId: number, frameId: number, present: boolean): void {
  let frames = tabs.get(tabId);
  if (!frames) { frames = new Map(); tabs.set(tabId, frames); }
  frames.set(frameId, present);

  const available = queryVideoAvailable(tabId);
  const clearAbsence = () => {
    const t = absenceTimers.get(tabId);
    if (t != null) { clearTimeout(t); absenceTimers.delete(tabId); }
  };

  if (available) {
    clearAbsence(); // видео снова есть — отменяем отложенное «пропало»
    pushAvailability(tabId, true);
  } else if (lastPushed.get(tabId) && absenceTimers.get(tabId) == null) {
    // Было доступно, стало нет — не гасим сразу: подмена <video> даёт короткий провал.
    const timer = setTimeout(() => {
      absenceTimers.delete(tabId);
      if (!queryVideoAvailable(tabId)) pushAvailability(tabId, false);
    }, ABSENCE_DEBOUNCE_MS) as unknown as number;
    absenceTimers.set(tabId, timer);
  }
}

/** Отправить доступность в frame 0 вкладки, только если она изменилась. */
function pushAvailability(tabId: number, available: boolean): void {
  if (lastPushed.get(tabId) === available) return;
  lastPushed.set(tabId, available);
  const msg: VideoAvailabilityMsg = { kind: 'video-availability', available };
  browser.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {
    // Do not cache a failed delivery: the next presence heartbeat must retry it.
    if (lastPushed.get(tabId) === available) lastPushed.delete(tabId);
  });
}

/** A newly loaded top document has not received the previous document's availability. */
export function beginAvailabilityDelivery(tabId: number): void {
  lastPushed.delete(tabId);
}

/** Вкладка НАВИГИРУЕТСЯ на новый документ (Фаза 2): старые фреймы (кросс-доменные iframe
 *  прежней серии/страницы) вот-вот умрут, но webNavigation мы не слушаем — карта копила бы
 *  мёртвые frameId (островок висел бы на странице без видео; снапшот целился бы в дохлый
 *  фрейм). Чистим карту фреймов и absence-таймер; новый документ отрепортит присутствие
 *  заново. Сбрасываем и кеш доставки: новый документ ещё не получал доступность. */
export function resetTabFrames(tabId: number): void {
  tabs.delete(tabId);
  lastPushed.delete(tabId);
  const t = absenceTimers.get(tabId);
  if (t != null) { clearTimeout(t); absenceTimers.delete(tabId); }
}

/** Вкладка закрыта — вычищаем всё её состояние. */
export function forgetTab(tabId: number): void {
  tabs.delete(tabId);
  lastPushed.delete(tabId);
  const t = absenceTimers.get(tabId);
  if (t != null) { clearTimeout(t); absenceTimers.delete(tabId); }
}
