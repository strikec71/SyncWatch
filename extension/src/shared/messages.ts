import type { PlayerHealth } from './playback-health';
// Внутренние сообщения между частями расширения (content ⇆ background ⇆ popup).
// Это НЕ то же самое, что WireMessage из protocol.ts (тот — формат поверх WebSocket).

import type { PlayerAction, RosterPeer } from './protocol';

/** content-скрипт → background: локальное действие пользователя в плеере. */
export interface PlaybackContext {mediaEpoch?:string;mediaGeneration?:number;}
export interface PlayerEventMsg extends PlaybackContext {
  kind: 'player-event';
  action: PlayerAction;
  currentTime: number;
  rate?: number;
  paused: boolean; // намерение паузы (полный снимок)
}

/** background → content-скрипт: применить удалённую команду. */
export interface ApplyMsg {
  epoch?:string;generation?:number;
  sourceToken?: string;
  kind: 'apply';
  action: PlayerAction;
  currentTime: number;
  rate?: number;
  applyRate?: boolean;
  paused: boolean; // намерение паузы партнёра
}

/** background → content-скрипт активного фрейма: вернуть текущий снимок плеера. */
export interface GetSnapshotMsg { kind: 'get-snapshot'; }
/** Ответ на get-snapshot. `ready` — плеер доиграл метаданные (иначе снимок = мусор
 *  {paused:true,currentTime:0}; хаб такой отбраковывает, см. pushSnapshot). */
export interface PlayerSnapshot { paused: boolean; currentTime: number; rate: number; ready: boolean; sourceToken?: string; documentToken?: string; mediaSig?: string; }

/** content-скрипт → background: <video> доиграл метаданные (loadedmetadata/canplay).
 *  Cold-start (Фаза 1): не-хост просит повторный снапшот, когда плеер наконец готов. */
export interface VideoReadyMsg extends PlaybackContext { kind: 'video-ready'; sourceToken?: string; documentToken?: string; navigationId?: string; }

/** content-скрипт (верхний фрейм) → background: текущий URL страницы вкладки (Фаза 2).
 *  Хаб решает: установить baseline / подтвердить ожидаемую навигацию / транслировать
 *  партнёрам NAV / выровнять (гейт). Шлётся при загрузке, смене SPA-URL и периодически. */
export interface NavReportMsg { kind: 'nav-report'; url: string; documentToken?: string; }

/** content-скрипт (фрейм плеера) → background: текущий выбор серии/сезона/озвучки (Фаза 3).
 *  `sig` — каноническая подпись (одинакова у всех на одном тайтле), `human` — для ленты. */
export interface MediaSigMsg { kind: 'media-sig'; sig: string; human: string; }

/** background → content-скрипт активного фрейма: применить выбор серии/озвучки партнёра. */
export interface MediaApplyMsg { kind: 'media-apply'; sig: string; navigationId?: string; epoch?: string; generation?: number; }
export interface MediaCancelMsg { kind: 'media-cancel'; }

/** content-скрипт (фрейм плеера) → background: применить выбор партнёра НЕ удалось (у нас
 *  нет такой озвучки/серии). `actualSig` — наш реальный выбор сейчас (для починки baseline),
 *  null если плеер не готов. Хаб снимает луп-гард и не откатывает комнату (расхождение by design). */
export interface MediaApplyFailedMsg { kind: 'media-apply-failed'; actualSig: string | null; navigationId?: string; }

/** content-скрипт → background: показать тост в оверлее (напр. «партнёр на паузе»). */
export interface NoticeMsg { kind: 'notice'; text: string; }

/** content-скрипт → background: начало/конец буферизации (Фаза 2). */
export interface BufferingMsg extends PlaybackContext {
  kind: 'buffering';
  buffering: boolean;
  currentTime: number;
}

/** content-скрипт → background: периодическое биение позиции (Фаза 2). */
export interface BeatMsg extends PlaybackContext {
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
  sourceToken?: string;
  currentTime: number;
  ts: number;
  driftThreshold: number;
}

/** content-скрипт → background: у нас началась/закончилась реклама (Фаза 3). */
export interface AdMsg extends PlaybackContext {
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
 *  (миграция на `peers` — Фаза B); `peerPresent` учитывает только подключённых. */
export interface StatusMsg {
  kind: 'status';
  connected: boolean;
  chatSessionId?: string;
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
  protocolVersion?: number;
  playerHealth?: PlayerHealth;
  undoUntil?: number;
  wait?: {reason:string;deadline:number;count:number};
}

/** Plain-text messages are rendered exclusively with textContent. */
export interface ChatEntry {
  text: string;
  name: string;
  self: boolean;
  ts: number;
  legacyUnconfirmed?: true;
}
export interface SendChatMsg { kind: 'send-chat-message'; text: string; chatSessionId: string; }
export interface ChatPushMsg { kind: 'chat'; entry: ChatEntry; chatSessionId?: string; }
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

export interface PlayerHealthMsg extends PlaybackContext {kind:'player-health';health:PlayerHealth;}
export interface RoomHoldMsg {kind:'room-hold';active:boolean;paused:boolean;sourceToken?:string;}
export interface DiagnosticsMsg {kind:'get-diagnostics';}
export interface KickPeerMsg {kind:'kick-peer';target:number;}
export interface UndoSeekMsg {kind:'undo-seek';}
export interface MediaContextMsg {kind:'media-context';epoch:string;generation:number;}
export type RuntimeMessage =
  | PlayerHealthMsg | RoomHoldMsg | DiagnosticsMsg | KickPeerMsg | UndoSeekMsg | MediaContextMsg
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
  | MediaApplyMsg | MediaCancelMsg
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
  chatSessionId?: string;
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
  protocolVersion?: number;
  playerHealth?: PlayerHealth;
  undoUntil?: number;
  wait?: {reason:string;deadline:number;count:number};
}
