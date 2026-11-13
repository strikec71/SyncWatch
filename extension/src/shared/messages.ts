// Внутренние сообщения между частями расширения (content ⇆ background ⇆ popup).
// Это НЕ то же самое, что WireMessage из protocol.ts (тот — формат поверх WebSocket).

import type { PlayerAction, RosterPeer } from './protocol';

/** content-скрипт → background: локальное действие пользователя в плеере. */
export interface PlayerEventMsg {
  kind: 'player-event';
  action: PlayerAction;
  currentTime: number;
  rate?: number;
  paused: boolean; // намерение паузы (полный снимок)
}

/** background → content-скрипт: применить удалённую команду. */
export interface ApplyMsg {
  kind: 'apply';
  action: PlayerAction;
  currentTime: number;
  rate?: number;
  paused: boolean; // намерение паузы партнёра
}

/** background → content-скрипт активного фрейма: вернуть текущий снимок плеера. */
export interface GetSnapshotMsg { kind: 'get-snapshot'; }
/** Ответ на get-snapshot. `ready` — плеер доиграл метаданные (иначе снимок = мусор
 *  {paused:true,currentTime:0}; хаб такой отбраковывает, см. pushSnapshot). */
export interface PlayerSnapshot { paused: boolean; currentTime: number; rate: number; ready: boolean; }

/** content-скрипт → background: <video> доиграл метаданные (loadedmetadata/canplay).
 *  Cold-start (Фаза 1): не-хост просит повторный снапшот, когда плеер наконец готов. */
export interface VideoReadyMsg { kind: 'video-ready'; }

/** content-скрипт (верхний фрейм) → background: текущий URL страницы вкладки (Фаза 2).
 *  Хаб решает: установить baseline / подтвердить ожидаемую навигацию / транслировать
 *  партнёрам NAV / выровнять (гейт). Шлётся при загрузке, смене SPA-URL и периодически. */
export interface NavReportMsg { kind: 'nav-report'; url: string; }

/** content-скрипт (фрейм плеера) → background: текущий выбор серии/сезона/озвучки (Фаза 3).
 *  `sig` — каноническая подпись (одинакова у всех на одном тайтле), `human` — для ленты. */
export interface MediaSigMsg { kind: 'media-sig'; sig: string; human: string; }

/** background → content-скрипт активного фрейма: применить выбор серии/озвучки партнёра. */
export interface MediaApplyMsg { kind: 'media-apply'; sig: string; }

/** content-скрипт (фрейм плеера) → background: применить выбор партнёра НЕ удалось (у нас
 *  нет такой озвучки/серии). `actualSig` — наш реальный выбор сейчас (для починки baseline),
 *  null если плеер не готов. Хаб снимает луп-гард и не откатывает комнату (расхождение by design). */
export interface MediaApplyFailedMsg { kind: 'media-apply-failed'; actualSig: string | null; }

/** content-скрипт → background: показать тост в оверлее (напр. «партнёр на паузе»). */
export interface NoticeMsg { kind: 'notice'; text: string; }

/** content-скрипт → background: начало/конец буферизации (Фаза 2). */
export interface BufferingMsg {
  kind: 'buffering';
  buffering: boolean;
  currentTime: number;
}

/** content-скрипт → background: периодическое биение позиции (Фаза 2). */
export interface BeatMsg {
  kind: 'beat';
  currentTime: number;
  playing: boolean;
}

/** background → content-скрипт: партнёр буферизуется — встать/сняться с паузы (Фаза 2). */
export interface BufferControlMsg {
  kind: 'buffer-control';
  buffering: boolean;
}

/** background → content-скрипт (Slave): подтянуть позицию к Master при дрейфе (Фаза 2). */
export interface SyncTimeMsg {
  kind: 'sync-time';
  currentTime: number;
  ts: number;
  driftThreshold: number;
}

/** content-скрипт → background: у нас началась/закончилась реклама (Фаза 3). */
export interface AdMsg {
  kind: 'ad';
  ad: boolean;
}

/** background → content-скрипт: у партнёра реклама — держать/снять паузу (Фаза 3). */
export interface AdControlMsg {
  kind: 'ad-control';
  ad: boolean;
}

/** background → оверлей (верхний фрейм): событие активности для ленты (Фаза 5+). */
export interface EventMsg {
  kind: 'event';
  text: string;
  ts: number;
}

/** background → оверлей (верхний фрейм): текущее блокирующее состояние от партнёра
 *  для центрального баннера (Фаза 7). Текст/таймер баннер считает сам. */
export interface BannerMsg {
  kind: 'banner';
  state: 'none' | 'peer-paused' | 'peer-ad' | 'peer-buffer';
  since: number; // ts начала состояния (для count-up таймера рекламы)
  name: string;  // имя партнёра
}

/** островок/инвайт → background: подключить ЭТУ вкладку к комнате (room — per-tab,
 *  едет в сообщении; serverUrl опционален, иначе берётся глобальная настройка). */
export interface ConnectMsg { kind: 'connect'; room: string; serverUrl?: string; }
export interface OpenSettingsMsg { kind: 'open-settings'; room?: string; serverUrl?: string; }
export interface ApproveConnectionMsg { kind: 'approve-connection'; tabId: number; room: string; serverUrl: string; }
export interface DisconnectMsg { kind: 'disconnect'; }
export interface GetStatusMsg { kind: 'get-status'; }

/** overlay/тест → background: переключить соло/синхрон (detach). Фаза A. */
export interface SetModeMsg { kind: 'set-mode'; detached: boolean; }

/** host → background: выдать/забрать право управления участнику. Фаза A. */
export interface SetControlMsg {
  kind: 'set-control';
  action: 'grant' | 'revoke';
  target: number;
}

/** overlay → background: гость просит право управления. bg шлёт REQUEST_CONTROL. Фаза B. */
export interface RequestControlMsg { kind: 'request-control'; }

/** background → overlay (frame 0): host получил REQUEST_CONTROL — предложить выдать право.
 *  `from` = connId просителя (совпадает со строкой roster), `name` — его имя для тоста/подсветки. */
export interface ControlRequestMsg { kind: 'control-request'; from: number; name: string; }

/** content-скрипт (любой фрейм) → background: есть ли в этом фрейме <video>.
 *  Хаб агрегирует по вкладке, чтобы островок всплывал только на страницах с видео. */
export interface VideoPresenceMsg { kind: 'video-presence'; present: boolean; }

/** background → content-скрипт (frame 0): в этой вкладке есть/нет видео (в любом фрейме). */
export interface VideoAvailabilityMsg { kind: 'video-availability'; available: boolean; }

/** content-скрипт (frame 0) → background: запрос текущей доступности видео при загрузке.
 *  Ответ: `{ available: boolean }`. Закрывает гонку «дочерний фрейм отрепортил раньше подписки». */
export interface QueryVideoMsg { kind: 'query-video'; }

/** background → оверлей: снимок состояния (roster-based, Фаза A).
 *  `peerPresent`/`peerName` сохранены для обратной совместимости с оверлеем
 *  (миграция на `peers` — Фаза B); `peerPresent = peers.length > 1`. */
export interface StatusMsg {
  kind: 'status';
  connected: boolean;
  connectionState: ConnectionState;
  serverUrl?: string;
  error?: string;
  peerPresent: boolean;
  room: string;
  deviceName: string;
  peerName: string;
  peers: RosterPeer[];
  amHost: boolean;
  amController: boolean;
  detached: boolean;
  /** Наш connId (== session.myConnId, -1 вне комнаты) — оверлей метит строку «вы». */
  self: number;
}

/** Plain-text messages are rendered exclusively with textContent. */
export interface ChatEntry {
  text: string;
  name: string;
  self: boolean;
  ts: number;
}
export interface SendChatMsg { kind: 'send-chat-message'; text: string; }
export interface ChatPushMsg { kind: 'chat'; entry: ChatEntry; }
export interface GetChatLogMsg { kind: 'get-chat-log'; }
export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface ChatInputRequestMsg { kind: 'chat-input-request'; }
export interface HudFullscreenMsg { kind: 'hud-fullscreen'; fullscreen: boolean; }
export interface QueryChatAvailabilityMsg { kind: 'query-chat-availability'; }
/** Child claims/releases the fullscreen HUD; background mirrors this to frame 0. */
export interface HudPresenterMsg { kind: 'hud-presenter'; active: boolean; }
export interface PrivateChatTokenMsg { kind: 'private-chat-token'; role: 'chat' | 'captions'; }
export interface PrivateChatRegisterMsg { kind: 'private-chat-register'; token: string; }
export interface PrivateChatReleaseMsg { kind: 'private-chat-release'; token: string; }

export type RuntimeMessage =
  | ChatInputRequestMsg
  | HudFullscreenMsg
  | QueryChatAvailabilityMsg
  | HudPresenterMsg
  | PrivateChatTokenMsg
  | PrivateChatRegisterMsg
  | PrivateChatReleaseMsg
  | PlayerEventMsg
  | ApplyMsg
  | VideoReadyMsg
  | NavReportMsg
  | MediaSigMsg
  | MediaApplyMsg
  | MediaApplyFailedMsg
  | BufferingMsg
  | BeatMsg
  | BufferControlMsg
  | SyncTimeMsg
  | AdMsg
  | AdControlMsg
  | EventMsg
  | BannerMsg
  | GetSnapshotMsg
  | NoticeMsg
  | ConnectMsg
  | OpenSettingsMsg
  | ApproveConnectionMsg
  | DisconnectMsg
  | GetStatusMsg
  | SetModeMsg
  | SetControlMsg
  | RequestControlMsg
  | ControlRequestMsg
  | VideoPresenceMsg
  | VideoAvailabilityMsg
  | QueryVideoMsg
  | StatusMsg
  | SendChatMsg
  | ChatPushMsg
  | GetChatLogMsg;

/** Снимок состояния хаба для оверлея/теста. Roster-based (Фаза A + `self` Фаза B). */
export interface StatusSnapshot {
  connected: boolean;
  connectionState: ConnectionState;
  serverUrl?: string;
  error?: string;
  peerPresent: boolean;
  room: string;
  deviceName: string;
  peerName: string;
  peers: RosterPeer[];
  amHost: boolean;
  amController: boolean;
  detached: boolean;
  /** Наш connId (== session.myConnId, -1 вне комнаты) — оверлей метит строку «вы». */
  self: number;
}
