import type { PlayerHealth } from '../shared/playback-health';
// Универсальный детект и управление плеером внутри одного фрейма.
// Работает в каждом фрейме (all_frames); фрейм без <video> просто простаивает.

import browser from '../shared/browser';
import type { PlayerAction } from '../shared/protocol';
import type {
  PlayerEventMsg,
  BufferingMsg,
  BeatMsg,
  AdMsg,
  PlayerSnapshot,
  VideoPresenceMsg,
  VideoReadyMsg,
  MediaSigMsg,
  MediaApplyFailedMsg,
  NoticeMsg,
} from '../shared/messages';
import { findAdapter, queryVideosDeep, playerCapabilities, type SiteAdapter } from './adapters';
import { isVideoCandidate } from './video-candidate';
import { driftDecision, DriftNudger } from './drift';

/** Cold-start: отложенная команда, пока <video> ещё не готов (балансеры создают его
 *  лениво). readyState<1 или бесконечная duration → метаданных нет, применять некуда. */
export function shouldDeferApply(p: { hasVideo: boolean; readyState: number; durationFinite: boolean }): boolean {
  return !p.hasVideo || p.readyState < 1 || !p.durationFinite;
}

interface PendingApply { expiresAt:number; action: PlayerAction; currentTime: number; playbackRate?: number; paused: boolean; }
interface PlaybackEcho { action: 'play' | 'pause'; }

const AD_POLL_MS = 500; // как часто проверяем состояние рекламы
const PRESENCE_REASSERT_MS = 4000; // ре-репорт «видео есть» — восстановление после выгрузки SW

const SEEK_EPSILON = 0.5;   // сек: порог, ниже которого не трогаем currentTime
const APPLY_RELEASE_MS = 400; // окно подавления seek/rate/waiting от программного изменения
const HEARTBEAT_MS = 3000;  // период биения позиции (Фаза 2)
const BUFFER_WATCHDOG_MS = 1000; // как часто сторож проверяет выход из буферизации
const MAX_BUFFER_HOLD_MS = 30000; // жёсткий предел холда буфера — страховка от «зависшего» ожидания
const HARD_SEEK_S = 4;      // сек: выше этого дрейфа плавным нуджем не догнать — жёсткий seek
const NUDGE_FACTOR = 0.08;  // ±8% к базовой скорости — плавная подстройка при умеренном дрейфе

export class PlayerController {
  private video: HTMLVideoElement | null = null;
  private desiredPaused=true;
  private lastProgressAt=performance.now();
  private lastProgressTime=0;
  private progressStalled=false;
  private roomHeld=false;
  private holdTimer:number|null=null;
  private legacyHoldTimer:number|null=null;
  private mediaEpoch='';
  private mediaGeneration=0;
  private healthKey='';
  private videoCandidateCount = 0;
  private scannedAdapter: SiteAdapter | null = null;
  private isApplyingRemote = false;
  private applyTimer: number | null = null;
  // play/pause arrive as queued media tasks. Match the events we actually requested,
  // instead of swallowing every genuine user toggle during a blanket timeout.
  private playbackEchoes: PlaybackEcho[] = [];
  private observer: MutationObserver | null = null;
  private isBuffering = false;        // мы сейчас буферизуемся (Фаза 2)
  private bufferWatchdog: number | null = null; // сторож выхода из буферизации (см. checkBufferRecovered)
  private bufferStartedAt = 0;        // Date.now() старта буферизации — для жёсткого предела холда
  private bufferStartTime = 0;        // v.currentTime на старте — «позиция сдвинулась» = возобновились
  private pausedByPeerBuffer = false; // нас поставил на паузу буфер партнёра (Фаза 2)
  private isAdActive = false;         // у нас сейчас идёт реклама (Фаза 3)
  private pausedByPeerAd = false;     // нас поставила на паузу реклама партнёра (Фаза 3)
  private lastLocalActionTs = 0;      // когда мы сами play/pause/seek — защита от отката дрейфом
  private hasVideo = false;           // есть ли в этом фрейме <video> (для гейтинга островка)
  private presenceReported = false;   // отправляли ли хотя бы раз статус присутствия
  private pendingApply: PendingApply | null = null; // отложенная команда до готовности <video> (Фаза 1)
  private awaitingGesture = false;    // автоплей заблокирован — ждём клик/клавишу, чтобы доиграть play (Фаза 1)
  private autoplayRetry: (() => void) | null = null;
  private playbackRequest = 0;
  private readySent = false;          // отправляли ли video-ready для ТЕКУЩЕГО элемента (раз на элемент)
  private readonly documentToken = crypto.getRandomValues(new Uint32Array(4)).join('-');
  private sourceToken = '';
  private metadataSource = '';
  private sourceUrl = '';
  private sourceObject: HTMLVideoElement['srcObject'] = null;
  private mediaSelection?: {
    id: string;
    sig: string;
    previousSource: string;
    previousVideo: HTMLVideoElement | null;
    previousUrl: string;
    previousObject: HTMLVideoElement['srcObject'];
  };
  private lastSigReported: string | null = null; // последняя отправленная подпись серии/озвучки (Фаза 3)
  private lastSigSourceToken = '';
  private driftStrikes = 0;           // сколько BEAT подряд дрейф превысил порог (нужно ≥2 для коррекции)
  private nudger = new DriftNudger();  // плавная подстройка скоростью при умеренном дрейфе (пункт 1)

  start(): void {
    this.scan();
    window.addEventListener('pagehide', () => this.updatePresence(false));
    window.addEventListener('pageshow', () => this.scan());
    this.observer = new MutationObserver(() => this.scan());
    this.observer.observe(document.documentElement, { childList: true, subtree: true });
    // Плееры иногда подменяют <video> без мутаций в нашем поддереве — добиваем поллингом.
    window.setInterval(() => {this.scan();this.reportHealth();}, 2000);
    // Heartbeat позиции: гонит content-скрипт (alarms слишком грубые, мин. 30с).
    window.setInterval(() => this.beat(), HEARTBEAT_MS);
    // Отслеживание рекламы (sync-aware): при своей рекламе держим партнёра на паузе.
    window.setInterval(() => this.checkAd(), AD_POLL_MS);
    // Ре-репорт присутствия: восстанавливает карту в background после выгрузки SW.
    window.setInterval(() => { if (this.hasVideo) this.sendPresence(true); this.reportHealth(true); }, PRESENCE_REASSERT_MS);
  }

  /** Сообщить background, есть ли в этом фрейме видео. Пуш при смене состояния или
   *  впервые; ре-репорт `true` идёт периодически (идемпотентно для агрегатора). */
  private updatePresence(present: boolean): void {
    if (this.presenceReported && present === this.hasVideo) return;
    this.hasVideo = present;
    this.presenceReported = true;
    this.sendPresence(present);
  }

  private sendPresence(present: boolean): void {
    const msg: VideoPresenceMsg = { kind: 'video-presence', present };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  /** Периодическое биение позиции в background (только при воспроизведении, не во время рекламы). */
  private beat(): void {
    const v = this.video;
    if (!v || v.paused || v.ended || this.isAdActive) return;
    const msg: BeatMsg = { kind: 'beat', ...this.context(), currentTime: v.currentTime, playing: true };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  /** Детект начала/конца рекламы через сайт-адаптер → уведомление партнёра. */
  private checkAd(): void {
    const adapter = findAdapter(location.hostname, document);
    const adNow = adapter?.isAd?.(document) ?? false;
    if (adNow === this.isAdActive) return;
    this.isAdActive = adNow;
    if (adNow) this.cancelNudge(); // началась своя реклама — подстройку скоростью снимаем
    else if (this.heldByPeer()) this.applyHold();
    const msg: AdMsg = { kind: 'ad', ...this.context(), ad: adNow };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  /** Найти и при необходимости переподключиться к активному <video>. */
  private scan(): void {
    const candidate = this.pickActiveVideo();
    if (!candidate && this.video) {
      if (this.isBuffering) this.setBuffering(false);
      this.detach();
    }
    if (candidate && candidate !== this.video) {
      this.attach(candidate);
    }
    // Присутствие видео для гейтинга островка. Подмена <video> всегда даёт непустого
    // кандидата → не мигаем; `false` уходит только когда видео реально нет во фрейме.
    this.updatePresence(candidate != null);
    this.refreshSource();
    // Синхрон серии/озвучки (Фаза 3): репорт подписи выбора при смене (только сайты с адаптером).
    this.checkMediaSig();
    this.reportReadySource();
  }

  /** Если у фрейма есть адаптер с выбором серии/сезона/озвучки — сообщаем хабу подпись
   *  при её смене. Дженерик-фолбэка нет: только явные адаптеры (Kodik), иначе синхронить нечего. */
  private checkMediaSig(): void {
    if (this.mediaSelection || !this.hasReadySource()) return;
    const adapter = findAdapter(location.hostname, document);
    const sel = adapter?.getSelection?.(document) ?? null;
    if (!sel) return;
    if (sel.sig === this.lastSigReported) return;
    if (this.lastSigSourceToken === this.sourceToken) return;
    this.lastSigReported = sel.sig;
    this.lastSigSourceToken = this.sourceToken;
    const msg: MediaSigMsg = { kind: 'media-sig', sig: sel.sig, human: sel.human };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  /** Применить выбор серии/озвучки партнёра: драйвим родной UI плеера через адаптер.
   *  Он сам сменит источник → checkMediaSig затем отрепортит новое состояние (хаб подтвердит).
   *  Если применить не удалось (у нас нет такой озвучки/серии — наборы различаются) — сообщаем
   *  хабу наш РЕАЛЬНЫЙ выбор, чтобы он снял луп-гард и починил baseline (не откатывая комнату). */
  applyMediaSelection(sig: string, navigationId: string): void {
    this.refreshSource();
    const pending = {
      id: navigationId,
      sig,
      previousSource: this.sourceToken,
      previousVideo: this.video,
      previousUrl: this.sourceUrl,
      previousObject: this.sourceObject,
    };
    this.mediaSelection = pending;
    this.pendingApply = null;
    this.cancelAutoplayRetry();
    this.cancelNudge();
    const adapter = findAdapter(location.hostname, document);
    const isCurrent = (): boolean => this.mediaSelection === pending;
    const done = (ok: boolean): void => {
      if (!isCurrent()) return;
      if (ok) { this.scan(); return; }
      const actualSig = adapter?.getSelection?.(document)?.sig ?? null;
      const msg: MediaApplyFailedMsg = { kind: 'media-apply-failed', actualSig, navigationId };
      browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
    };
    if (adapter?.applySelection) adapter.applySelection(sig, document, done, isCurrent);
    else done(false);
  }

  private resetSource(): void {
    this.sourceToken = crypto.getRandomValues(new Uint32Array(4)).join('-');
    this.readySent = false;
  }

  private refreshSource(): void {
    const v = this.video;
    if (!v || (v.currentSrc === this.sourceUrl && v.srcObject === this.sourceObject)) return;
    this.sourceUrl = v.currentSrc;
    this.sourceObject = v.srcObject;
    this.resetSource();
  }

  private onSourceEmptied = (): void => { this.resetSource(); };

  private sourceReady(): boolean {
    return !!this.video && this.video.readyState >= 1 && Number.isFinite(this.video.duration);
  }

  private hasReadySource(): boolean {
    return this.sourceReady() && this.metadataSource === this.sourceToken;
  }

  acceptsSource(sourceToken?: string): boolean {
    this.refreshSource();
    return !this.mediaSelection && (!sourceToken || (sourceToken === this.sourceToken && this.hasReadySource()));
  }

  cancelMediaSelection(): void {
    this.mediaSelection = undefined;
  }

  private reportReadySource(): void {
    if (!this.hasReadySource()) return;
    const pending = this.mediaSelection;
    if (pending) {
      const selection = findAdapter(location.hostname, document)?.getSelection?.(document);
      const sourceChanged = this.sourceUrl !== pending.previousUrl || this.sourceObject !== pending.previousObject ||
        (this.video === pending.previousVideo && this.sourceToken !== pending.previousSource);
      if (selection?.sig !== pending.sig || !sourceChanged) return;
      this.mediaSelection = undefined;
      this.lastSigReported = pending.sig;
      this.lastSigSourceToken = this.sourceToken;
    } else if (this.readySent) return;
    this.readySent = true;
    const msg: VideoReadyMsg = {
      kind: 'video-ready', ...this.context(), sourceToken: this.sourceToken,
      documentToken: this.documentToken, navigationId: pending?.id,
    };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  private pickActiveVideo(): HTMLVideoElement | null {
    // 0) Сайт-специфичный оверрайд, если для хоста/DOM есть адаптер.
    const adapter = findAdapter(location.hostname, document);
    this.scannedAdapter = adapter;
    if (adapter) {
      const v = adapter.pick(document);
      if (v && isVideoCandidate(v)) {
        // A successful adapter scan discovers only its selected video.
        this.videoCandidateCount = 1;
        return v;
      }
      // адаптер не нашёл — мягко откатываемся к универсальной эвристике ниже
    }

    // Универсальный фолбэк (с проникновением в открытые shadow root).
    const videos = queryVideosDeep().filter(video => isVideoCandidate(video));
    this.videoCandidateCount = Math.min(100, videos.length);
    if (videos.length === 0) return null;

    // 1) реально играющее видео — лучший признак активного плеера
    const playing = videos.find((v) => !v.paused && !v.ended && v.readyState > 2);
    if (playing) return playing;

    // 2) иначе — самое большое по площади из тех, у кого есть длительность
    const withDuration = videos
      .filter((v) => Number.isFinite(v.duration) && v.duration > 0)
      .sort((a, b) => area(b) - area(a));
    return withDuration[0] ?? videos[0];
  }

  private attach(video: HTMLVideoElement): void {
    this.progressStalled=false;this.lastProgressTime=video.currentTime;this.lastProgressAt=performance.now();
    // Плеер мог подменить <video> прямо во время буферизации (частый случай — смена
    // качества): старый элемент уже не пришлёт `playing`, поэтому снимаем зависший холд,
    // иначе партнёр остаётся на нашей паузе до переподключения.
    if (this.isBuffering) this.setBuffering(false);
    this.detach();
    this.video = video;
    this.sourceUrl = video.currentSrc;
    this.sourceObject = video.srcObject;
    this.resetSource();
    this.driftStrikes = 0;  // новый плеер — счётчик дрейфа с нуля
    video.addEventListener('play', this.onPlay);
    video.addEventListener('pause', this.onPause);
    video.addEventListener('seeked', this.onSeeked);
    video.addEventListener('ratechange', this.onRate);
    video.addEventListener('waiting', this.onWaiting);
    video.addEventListener('stalled', this.onWaiting);
    video.addEventListener('playing', this.onPlaying);
    // Cold-start (Фаза 1): дождаться метаданных, чтобы доиграть отложенную команду и
    // сообщить хабу о готовности. Если элемент уже готов — дёргаем onReady сразу.
    video.addEventListener('loadedmetadata', this.onMetadataLoaded);
    video.addEventListener('canplay', this.onReady);
    video.addEventListener('durationchange', this.onReady);
    video.addEventListener('emptied', this.onSourceEmptied);
    if (this.roomHeld || this.pausedByPeerBuffer || this.pausedByPeerAd) this.applyHold();
    if (this.sourceReady()) this.onMetadataLoaded();
  }

  private detach(): void {
    if (!this.video) return;
    this.cancelNudge(); // уходит <video> — снимаем активную подстройку скоростью
    this.video.removeEventListener('play', this.onPlay);
    this.video.removeEventListener('pause', this.onPause);
    this.video.removeEventListener('seeked', this.onSeeked);
    this.video.removeEventListener('ratechange', this.onRate);
    this.video.removeEventListener('waiting', this.onWaiting);
    this.video.removeEventListener('stalled', this.onWaiting);
    this.video.removeEventListener('playing', this.onPlaying);
    this.video.removeEventListener('loadedmetadata', this.onMetadataLoaded);
    this.video.removeEventListener('canplay', this.onReady);
    this.video.removeEventListener('durationchange', this.onReady);
    this.video.removeEventListener('emptied', this.onSourceEmptied);
    this.playbackEchoes = [];
    this.cancelAutoplayRetry();
    this.video = null;
  }

  private onMetadataLoaded = () => {
    if (!this.sourceReady()) return;
    this.refreshSource();
    this.metadataSource = this.sourceToken;
    this.onReady();
  };

  /** <video> доиграл метаданные: раз на источник шлём video-ready хабу и доигрываем
   *  отложенную команду (если была). Гейт по readyState/duration — против ложных срабатываний. */
  private onReady = () => {
    const v = this.video;
    if (!v || v.readyState < 1 || !Number.isFinite(v.duration)) return;
    if(v.readyState>=3){this.progressStalled=false;this.lastProgressAt=performance.now();}
    this.refreshSource();
    this.checkMediaSig();
    this.reportReadySource();
    if (this.pendingApply) {
      const p = this.pendingApply;
      this.pendingApply = null;
      if(Date.now()<=p.expiresAt)this.applyRemote(p.action, p.currentTime, p.paused, p.playbackRate, true);
      else void browser.runtime.sendMessage({kind:'notice',text:'commandUnavailable'}).catch(()=>{});
    }
  };

  /** Транслировать локальное действие в background (если оно не вызвано сетью или рекламой). */
  private emit(action: PlayerAction): void {
    const playbackAction = action === 'play' || action === 'pause';
    if ((!playbackAction && this.isApplyingRemote) || this.isAdActive || !this.video) return;
    if(action==='play'||action==='pause')this.desiredPaused=action==='pause';
    if(action==='play'){this.lastProgressAt=performance.now();this.lastProgressTime=this.video.currentTime;this.progressStalled=false;}
    this.lastLocalActionTs = Date.now(); // защищаем свежую локальную команду от отката дрейфом
    const msg: PlayerEventMsg = {
      kind: 'player-event',
      ...this.context(),
      action,
      currentTime: this.video.currentTime,
      rate: this.video.playbackRate,
      // A second toggle may already have changed v.paused before this queued event.
      // Keep the state consistent with the particular edge being transmitted.
      paused: action === 'pause' ? true : action === 'play' ? false : this.heldByPeer()?this.desiredPaused:this.video.paused,
    };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  // last-writer-wins: локальные play/pause просто транслируем, удалённые — применяем.
  // Consume only corresponding remote playback edges; local input remains instant.
  private onPlay = () => {
    if (this.consumePlaybackEcho('play')) return;
    this.cancelAutoplayRetry();
    this.emit('play');
    // Keep the play intent for release, even when the server leaves the current WAIT in place.
    const v = this.video;
    if (v && !this.isAdActive && this.heldByPeer()) this.pauseRemote(v);
  };
  private onPause = () => {
    this.cancelNudge();
    if (this.consumePlaybackEcho('pause')) return;
    this.cancelAutoplayRetry();
    this.emit('pause');
  };
  private onSeeked = () => { this.cancelNudge(); this.emit('seek'); };
  // ratechange от нашего же нуджа/возврата НЕ транслируем (эхо-детект по lastSetRate).
  // Если скорость поменял кто-то ещё (юзер/сеть) во время нуджа — бросаем нудж и транслируем.
  private onRate = () => {
    const v = this.video;
    if (this.nudger.isActive && v && Math.abs(v.playbackRate - this.nudger.lastSetRate) < 0.001) return;
    if (this.nudger.isActive) this.nudger.abandon(); // rate перехватил юзер/сеть — отдаём скорость
    this.emit('rate');
  };

  /** Снять активную подстройку скоростью с возвратом базовой (общая точка для гейтов). */
  private cancelNudge(): void { this.nudger.cancel(this.video, APPLY_RELEASE_MS); }

  private consumePlaybackEcho(action: 'play' | 'pause'): boolean {
    const index = this.playbackEchoes.findIndex((echo) => echo.action === action);
    if (index === -1) return false;
    this.playbackEchoes.splice(index, 1);
    return true;
  }

  private pauseRemote(v: HTMLVideoElement): void {
    this.cancelAutoplayRetry();
    // A no-op pause queues no media event and must not hide a later local pause.
    if (v.paused) return;
    this.playbackEchoes.push({ action: 'pause' });
    v.pause();
  }

  /** Партнёр держит нас на паузе техническим холдом (буфер/реклама) — сквозь него не играем. */
  private heldByPeer(): boolean {
    return this.roomHeld || this.pausedByPeerBuffer || this.pausedByPeerAd || this.isAdActive;
  }

  /** Текущий снимок для синка новичка при входе (запрос get-snapshot от хаба).
   *  `ready:false` (плеер ещё не доиграл метаданные) → хаб отбракует мусорный снимок. */
  snapshot(): PlayerSnapshot {
    const v = this.video;
    this.refreshSource();
    this.checkMediaSig();
    const ready = !this.mediaSelection && this.hasReadySource();
    return {
      paused: this.heldByPeer()?this.desiredPaused:v?.paused ?? true,
      currentTime: v?.currentTime ?? 0,
      rate: v?.playbackRate ?? 1,
      ready,
      sourceToken: ready ? this.sourceToken : undefined,
      documentToken: this.documentToken,
      mediaSig: ready && this.lastSigSourceToken === this.sourceToken ? this.lastSigReported ?? undefined : undefined,
    };
  }

  // Буферизация: сообщаем партнёру, чтобы он подождал. Гейт isApplyingRemote
  // отсекает ложные срабатывания от наших же программных seek.
  private onWaiting = () => {
    if (this.isApplyingRemote || this.isBuffering || !this.video || this.video.paused) return;
    this.setBuffering(true);
  };

  private onPlaying = () => {
    this.progressStalled=false;this.lastProgressAt=performance.now();
    if (this.isBuffering) this.setBuffering(false);
  };

  /** Единая точка входа/выхода из буферизации: эмит партнёру + сторож-таймер.
   *  Сторож обязателен, потому что событие `playing` после смены качества/подмены <video>
   *  может НЕ прийти — тогда без него партнёр «завис» бы на нашей паузе до переподключения. */
  private setBuffering(on: boolean): void {
    if (on === this.isBuffering) return;
    this.isBuffering = on;
    if (on) {
      this.cancelNudge(); // буфер-холд — плавную подстройку снимаем
      this.bufferStartedAt = Date.now();
      this.bufferStartTime = this.video?.currentTime ?? 0;
      this.startBufferWatchdog();
    } else {
      this.stopBufferWatchdog();
    }
    this.emitBuffering(on);
  }

  private startBufferWatchdog(): void {
    if (this.bufferWatchdog != null) return;
    this.bufferWatchdog = window.setInterval(() => this.checkBufferRecovered(), BUFFER_WATCHDOG_MS);
  }

  private stopBufferWatchdog(): void {
    if (this.bufferWatchdog != null) { window.clearInterval(this.bufferWatchdog); this.bufferWatchdog = null; }
  }

  /** Резервный выход из буферизации, когда `playing` не пришёл (смена качества и т.п.):
   *  видео исчезло/встало/кончилось — либо реально пошло дальше — либо истёк жёсткий предел. */
  private checkBufferRecovered(): void {
    if (!this.isBuffering) { this.stopBufferWatchdog(); return; }
    const v = this.video;
    if (!v || v.paused || v.ended) { this.setBuffering(false); return; } // паузу синкнет своё событие
    const advanced = v.currentTime > this.bufferStartTime + 0.1;
    if (v.readyState >= 3 && advanced) { this.setBuffering(false); return; } // реально проигрывается снова
    if (Date.now() - this.bufferStartedAt > MAX_BUFFER_HOLD_MS) this.setBuffering(false); // страховка
  }

  private emitBuffering(buffering: boolean): void {
    if (!this.video || this.isAdActive) return; // буферизацию рекламы не транслируем
    const msg: BufferingMsg = { kind: 'buffering', ...this.context(), buffering, currentTime: this.video.currentTime };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
  }

  /** Применить удалённую команду (last-writer-wins), не порождая эхо.
   *  Технический холд буфера/рекламы партнёра имеет приоритет — сквозь него не играем. */
  applyRemote(action: PlayerAction, currentTime: number, paused: boolean, rate?: number, applyRate = false): void {
    if (!this.video) this.scan();
    if(!paused&&this.desiredPaused){this.lastProgressAt=performance.now();this.progressStalled=false;}
    this.desiredPaused=paused;
    if(paused)this.cancelAutoplayRetry();
    const v = this.video;
    if(v&&v.readyState>=1&&!Number.isFinite(v.duration)){void browser.runtime.sendMessage({kind:'notice',text:'playerUnsupported'}).catch(()=>{});return;}
    const playbackRate = (action === 'rate' || applyRate) && rate != null && Number.isFinite(rate) && rate > 0
      ? rate : undefined;
    // Cold-start (Фаза 1): плеер ещё не готов (нет <video>/метаданных) — не дропаем
    // команду, а откладываем; onReady доиграет её, когда балансер создаст и дозагрузит видео.
    if (shouldDeferApply({ hasVideo: !!v, readyState: v?.readyState ?? 0, durationFinite: v ? Number.isFinite(v.duration) : false })) {
      this.pendingApply = { action, currentTime, playbackRate, paused, expiresAt: Date.now() + 30_000 };
      return;
    }
    if (!v) return;

    this.isApplyingRemote = true;
    try {
      // Позицию выставляем для play/pause/seek (rate её не несёт).
      if (action !== 'rate' && Math.abs(v.currentTime - currentTime) > SEEK_EPSILON) {
        v.currentTime = currentTime;
      }
      if (playbackRate !== undefined) {
        this.nudger.abandon();
        v.playbackRate = playbackRate;
      }
      // Воспроизведение: последнее слово за отправителем, но не играем сквозь холд.
      if (!paused && !this.heldByPeer()) this.tryPlay(v);
      else if (paused) this.pauseRemote(v);
    } finally {
      this.releaseSoon();
    }
  }

  /** Попытка воспроизведения с обработкой отказа автоплея (Фаза 1). Голый catch
   *  раньше глотал отказ → позиция вставала, но play молча не срабатывал. */
  private tryPlay(v: HTMLVideoElement): void {
    const request = ++this.playbackRequest;
    const echo: PlaybackEcho | null = v.paused ? { action: 'play' } : null;
    if (echo) this.playbackEchoes.push(echo);
    const pending = v.play();
    const transitioned = !v.paused;
    void pending.catch((error: unknown) => {
      // Policy-denied play creates no event. An accepted play interrupted by a
      // pause still queues its play event, so its expectation must survive AbortError.
      const index = echo ? this.playbackEchoes.indexOf(echo) : -1;
      if (!transitioned && index !== -1) this.playbackEchoes.splice(index, 1);
      if (this.video !== v || request !== this.playbackRequest) return;
      // Rapid pause/play can abort an outstanding play promise; this is not an
      // autoplay-policy failure and must not arm an unsolicited resume gesture.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      this.onAutoplayBlocked();
    });
  }

  /** Автоплей заблокирован политикой браузера: тост + разовые слушатели жеста
   *  (клик/клавиша) на документе → повторить play, когда пользователь взаимодействует. */
  private onAutoplayBlocked(): void {
    if (this.awaitingGesture || !this.video?.paused) return;
    this.awaitingGesture = true;
    const msg: NoticeMsg = {
      kind: 'notice',
      text: 'Автовоспроизведение заблокировано — кликните по странице или нажмите ▶',
    };
    browser.runtime.sendMessage(msg).catch(() => { /* SW перезапускается */ });
    const retry = () => {
      this.cancelAutoplayRetry();
      const v = this.video;
      if (v && v.paused && !this.desiredPaused && !this.heldByPeer()) this.tryPlay(v);
    };
    this.autoplayRetry = retry;
    document.addEventListener('pointerdown', retry, { once: true, capture: true });
    document.addEventListener('keydown', retry, { once: true, capture: true });
  }

  private cancelAutoplayRetry(): void {
    this.playbackRequest++;
    if (this.autoplayRetry) {
      document.removeEventListener('pointerdown', this.autoplayRetry, { capture: true });
      document.removeEventListener('keydown', this.autoplayRetry, { capture: true });
      this.autoplayRetry = null;
    }
    this.awaitingGesture = false;
  }

  /** Партнёр буферизуется — встаём; возобновился — играем (если нет других холдов) (Фаза 2). */
  applyBufferControl(buffering: boolean): void {
    if (buffering === this.pausedByPeerBuffer) return;
    if (buffering && !this.heldByPeer() && this.video && !this.video.paused) this.desiredPaused = false;
    this.pausedByPeerBuffer = buffering;
    this.updateLegacyHold();
  }

  /** Партнёр в рекламе — встаём; закончилась — играем (если нет других холдов) (Фаза 3). */
  applyAdControl(ad: boolean): void {
    if (ad === this.pausedByPeerAd) return;
    if (ad && !this.heldByPeer() && this.video && !this.video.paused) this.desiredPaused = false;
    this.pausedByPeerAd = ad;
    this.updateLegacyHold();
  }

  /** Применить технический холд буфера/рекламы: пауза пока холд активен, иначе — возобновить. */
  private applyHold(): void {
    const v = this.video;
    if (!v || this.isAdActive) return;
    const held = this.heldByPeer();
    if (held === v.paused || (!held && this.desiredPaused)) return; // held → paused; released → playing
    this.isApplyingRemote = true;
    try {
      if (held) this.pauseRemote(v);
      else if(!this.desiredPaused)this.tryPlay(v); // снятие холда: play с жест-фолбэком при блоке автоплея
    } finally {
      this.releaseSoon();
    }
  }

  private context():{mediaEpoch?:string;mediaGeneration?:number}{return this.mediaEpoch?{mediaEpoch:this.mediaEpoch,mediaGeneration:this.mediaGeneration}:{};}
  setMediaContext(epoch:string,generation:number):boolean {
    if(epoch===this.mediaEpoch&&generation<this.mediaGeneration)return false;
    if(epoch!==this.mediaEpoch||generation!==this.mediaGeneration){
      this.pendingApply=null;this.cancelAutoplayRetry();
      this.pausedByPeerBuffer=false;this.pausedByPeerAd=false;this.roomHeld=false;
      if(this.holdTimer!==null)clearTimeout(this.holdTimer);this.holdTimer=null;
      if(this.legacyHoldTimer!==null)clearTimeout(this.legacyHoldTimer);this.legacyHoldTimer=null;
      this.mediaEpoch=epoch;this.mediaGeneration=generation;this.healthKey='';
    }
    return true;
  }
  setRoomHold(active:boolean,paused:boolean):void {
    this.desiredPaused=paused;
    if(active&&this.roomHeld){this.applyHold();return;}
    this.roomHeld=active;
    if(this.holdTimer!==null)clearTimeout(this.holdTimer);this.holdTimer=null;
    if(active)this.holdTimer=window.setTimeout(()=>{this.holdTimer=null;this.roomHeld=false;this.applyHold();},31_000);
    this.applyHold();this.reportHealth();
  }
  /** Same hold source reassertions do not extend this bound indefinitely. */
  private updateLegacyHold():void {
    if (!this.pausedByPeerBuffer && !this.pausedByPeerAd) {
      if (this.legacyHoldTimer !== null) clearTimeout(this.legacyHoldTimer);
      this.legacyHoldTimer = null;
    } else if (this.legacyHoldTimer === null) {
      this.legacyHoldTimer = window.setTimeout(() => {
        this.legacyHoldTimer = null;
        this.pausedByPeerBuffer = false;
        this.pausedByPeerAd = false;
        this.applyHold();
      }, 30_000);
    }
    this.applyHold();
  }
  health():PlayerHealth {
    const v=this.video,adapter=this.scannedAdapter;
    if(v){
      if(Math.abs(v.currentTime-this.lastProgressTime)>.05){this.lastProgressTime=v.currentTime;this.lastProgressAt=performance.now();this.progressStalled=false;}
      else if(this.desiredPaused){this.lastProgressAt=performance.now();this.progressStalled=false;}
      else if(!this.heldByPeer()&&!v.paused&&performance.now()-this.lastProgressAt>5000)this.progressStalled=true;
    }
    const ready=!!v&&!this.progressStalled&&v.readyState>=3&&Number.isFinite(v.duration)&&!this.isAdActive&&!this.isBuffering&&!this.awaitingGesture;
    return {state:this.awaitingGesture?'autoplay':!v?'searching':!Number.isFinite(v.duration)&&v.readyState>=1?'unsupported':this.isBuffering||this.isAdActive||this.progressStalled?'buffering':ready?'ready':'loading',
      adapter:adapter?.name??'generic',candidates:this.videoCandidateCount,ready,
      capabilities:playerCapabilities(v,adapter)};
  }
  private reportHealth(force=false):void {
    const health=this.health(),key=JSON.stringify(health);
    if(!force&&key===this.healthKey)return;this.healthKey=key;
    void browser.runtime.sendMessage({kind:'player-health',health,...this.context()}).then((reply:unknown)=>{const c=reply as {epoch?:string;generation?:number}|undefined;if(c?.epoch&&c.generation!==undefined)this.setMediaContext(c.epoch,c.generation);}).catch(()=>{});
  }

  private static readonly LOCAL_ACTION_COOLDOWN_MS = 1500;

  /** Не-опорный по дрейфу подтягивается к опорному при дрейфе сверх порога (Фаза 2).
   *  Двухступенчато: умеренный дрейф добираем плавно скоростью (нудж), большой — жёстким
   *  seek. Коррекция только после ДВУХ превышений подряд — одиночный выброс (лаг) не дёргает. */
  applyDriftCorrection(currentTime: number, _ts: number, threshold: number): void {
    const v = this.video;
    // Гейты коррекции: нет видео / буфер / реклама / пауза / конец / кулдаун после своей
    // команды (не откатываем свежую локальную позицию) — счётчик в ноль, нудж снимаем.
    const cooldown = Date.now() - this.lastLocalActionTs < PlayerController.LOCAL_ACTION_COOLDOWN_MS;
    if (!v || !playerCapabilities(v,findAdapter(location.hostname,document)).rate || this.isBuffering || this.isAdActive || v.paused || v.ended || cooldown) {
      this.driftStrikes = 0;
      this.cancelNudge();
      return;
    }
    // ВАЖНО: НЕ компенсируем задержку через `ts` — он со стенных часов ДРУГОЙ машины, а
    // часы двух ПК не синхронны (рассинхрон в секунды — норма). Эта «компенсация» вносила
    // перекос часов прямо в позицию → откаты на 5–7с каждым биением. Реальная сетевая
    // задержка (доли секунды) и так покрыта порогом `threshold`.
    const diff = v.currentTime - currentTime; // знак: >0 мы впереди опорного, <0 отстаём
    if (Math.abs(diff) <= threshold) {
      this.driftStrikes = 0;
      this.cancelNudge(); // сошлись — возвращаем базовую скорость
      return;
    }
    this.driftStrikes++;
    const decision = driftDecision(diff, threshold, HARD_SEEK_S, this.driftStrikes);
    if (decision === 'none') return; // одиночный выброс — ждём подтверждения следующим битом
    if (decision === 'seek') {
      this.driftStrikes = 0;
      this.cancelNudge();
      this.isApplyingRemote = true;
      try {
        v.currentTime = currentTime;
      } finally {
        this.releaseSoon();
      }
      return;
    }
    this.nudger.start(v, diff, NUDGE_FACTOR); // 'nudge' — плавная подстройка скоростью
  }

  /** Снять флаг isApplyingRemote после того, как отработают вызванные нами события. */
  private releaseSoon(): void {
    if (this.applyTimer) window.clearTimeout(this.applyTimer);
    this.applyTimer = window.setTimeout(() => { this.isApplyingRemote = false; }, APPLY_RELEASE_MS);
  }
}

function area(v: HTMLVideoElement): number {
  const r = v.getBoundingClientRect();
  return r.width * r.height;
}
