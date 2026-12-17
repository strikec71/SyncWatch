import { emptyHealth } from '../shared/playback-health';
import { updatePlayerHealth, diagnosticReport } from './diagnostics';
// Background service worker — тонкая точка входа ХАБА.
// Синхрон — принадлежность ВКЛАДКИ: сессия резолвится по `sender.tab.id` (реестр в
// state.ts), у каждой вкладки свой WS/комната/roster/островок. Логика по модулям:
//   state.ts      — реестр сессий по вкладкам, константы, селекторы, sendWire
//   connection.ts — WS-жизнецикл per-session, hardened reconnect, watchdog, onWire
//   roster.ts     — зеркало roster, баннер, уведомления, статус-снимок (per-session)
//   sync.ts       — player-event→STATE (гейтинг+detach), applyRemote, снапшоты, дрейф
//   presence.ts   — агрегатор наличия <video> по вкладке (гейт островка)
// Засыпание SW гасим WS keepalive (PING) по browser.alarms; аларм-тик итерирует все сессии.

import browser from '../shared/browser';
import { isPlayerPage } from '../shared/player-page';
import { translate } from '../shared/i18n';
import { loadSettings, saveSettings, migrateSettings } from '../shared/settings';
import type {
  RuntimeMessage,
  NoticeMsg,
  SetModeMsg,
  SetControlMsg,
  StatusSnapshot,
} from '../shared/messages';
import {
  type Session,
  sendWire,
  amHost,
  getSession,
  peekSession,
  forgetSession,
  allSessions,
  KEEPALIVE_ALARM,
  RECONNECT_ALARM,
} from './state';
import { connect, disconnect, cancelReconnect, checkWatchdog, checkIdle, reconnectTick, maybeResume, checkCommandReceipts, cancelStoredRecovery, skipStartupRecovery, restoreAcceptedSessions, checkpointAcceptedSession, cancelRecoveryOnNavigation } from './connection';
import { clearLegacyPlaybackHold, onPlayerEvent, onBuffering, onBeat, onAd, onVideoReady, sendToActiveFrame } from './sync';
import { onNavReport, onMediaSig, onMediaApplyFailed, onNavigationVideoReady, interruptNavigation } from './nav';
import { notifyEvent, notifyPopup, statusSnapshot } from './roster';
import { activePlayerFrame, onVideoPresence, queryVideoAvailable, beginAvailabilityDelivery, resetTabFrames, forgetTab } from './presence';
import { onSendChatMessage } from './chat';
import { normalizeRelayUrl, isSettingsSender } from '../shared/security';
import { parseRuntimeInput } from '../shared/runtime-validation';
import { issuePrivateChatToken, registerPrivateChat, releasePrivateChat, isPrivateChatPage, privateChatAuthorized, forgetPrivateChatTab } from './private-chat';
import { hudPresenterFrame, setHudPresenter, sendToHudPresenter, forgetHudTab } from './hud-routing';

/** Last top-frame fullscreen/chat eligibility, including frames that load after the broadcast. */
const chatEligibilityByTab = new Map<number, { frameId: number; enabled: boolean }>();
function canOpenChat(tabId: number | undefined): boolean {
  if (tabId == null) return false;
  const eligibility = chatEligibilityByTab.get(tabId);
  return eligibility?.enabled === true && eligibility.frameId === hudPresenterFrame(tabId) && peekSession(tabId)?.connected === true;
}


/** Снимок «вкладка не в комнате» — для get-status от ещё не подключённой вкладки. */
function emptySnapshot(): StatusSnapshot {
  return {
    connected: false, connectionState: 'disconnected', peerPresent: false, room: '', deviceName: '', peerName: '',
    peers: [], amHost: false, amController: false, detached: false, self: -1,
  };
}

browser.runtime.onMessage.addListener(
  (raw: unknown, sender, sendResponse) => {
    if (sender.id !== undefined && sender.id !== browser.runtime.id) return;
    const msg = parseRuntimeInput(raw);
    if (!msg) { sendResponse({ ok: false, error: 'INVALID_MESSAGE' }); return; }
    const tabId = sender.tab?.id;
    const frameId = sender.frameId ?? 0;
    if ((tabId !== undefined && (!Number.isSafeInteger(tabId) || tabId < 0)) || !Number.isSafeInteger(frameId) || frameId < 0) return;
    // Treat query/fragment variants as private pages, but accept commands only from the exact document.
    if (isPrivateChatPage(sender.url?.split('#', 1)[0]) && msg.kind !== 'private-chat-register' &&
        (sender.url !== browser.runtime.getURL('chat.html') || tabId === undefined || !privateChatAuthorized(tabId, frameId, msg.kind))) {
      sendResponse({ ok: false, error: 'UNAUTHORIZED' }); return;
    }

    if(tabId!=null&&['player-event','buffering','beat','ad'].includes(msg.kind)){
      const s=peekSession(tabId),context=msg as {mediaEpoch?:string;mediaGeneration?:number};
      if(s?.protocolVersion===2&&(context.mediaEpoch!==s.serverEpoch||context.mediaGeneration!==s.generation))return;
    }

    switch (msg.kind) {
      case 'private-chat-token':
        if (tabId == null) { sendResponse({ error: 'UNAUTHORIZED' }); return; }
        try { sendResponse({ token: issuePrivateChatToken(tabId, frameId, msg.role) }); }
        catch { sendResponse({ error: 'PRIVATE_CHAT_CAPACITY' }); }
        return;
      case 'private-chat-register': {
        const role = tabId == null ? null : registerPrivateChat(tabId, frameId, sender.url, msg.token);
        const session = tabId != null && role ? peekSession(tabId) : undefined;
        sendResponse({ ok: role !== null, role, status: session ? statusSnapshot(session) : emptySnapshot() });
        return;
      }
      case 'private-chat-release':
        if (tabId != null) releasePrivateChat(tabId, frameId, msg.token);
        sendResponse({ ok: true });
        return;
      case 'open-settings': {
        sendResponse({ ok: false, error: 'SETTINGS_IN_WIDGET' });
        return;
      }
      case 'approve-connection': {
        if (!isSettingsSender(sender, browser.runtime.id, browser.runtime.getURL('settings.html'))) {
          sendResponse({ ok: false, error: 'UNAUTHORIZED' }); return;
        }
        const relay = normalizeRelayUrl(msg.serverUrl);
        if (!relay) { sendResponse({ ok: false, error: 'SERVER_INVALID' }); return; }
        void (async () => {
          try {
            skipStartupRecovery(msg.tabId);
            const target = await browser.tabs.get(msg.tabId);
            const session = getSession(msg.tabId);
            const approvalEpoch = ++session.connectEpoch;
            const settings = await loadSettings();
            const trustedRelayUrls = [...new Set([...settings.trustedRelayUrls, settings.serverUrl, relay].map(normalizeRelayUrl).filter((url): url is string => url !== null))].slice(-32);
            await saveSettings({ serverUrl: relay, trustedRelayUrls, room: msg.room });
            if (session.connectEpoch !== approvalEpoch || peekSession(msg.tabId) !== session) { sendResponse({ ok: false, error: 'CONNECT_CANCELLED' }); return; }
            cancelReconnect(session);
            sendResponse(await connect(session, msg.room, relay, target.url ?? ''));
          } catch { sendResponse({ ok: false, error: 'CONNECT_FAILED' }); }
        })();
        return true;
      }
      case 'hud-presenter':
        if (tabId != null && typeof msg.active === 'boolean' && setHudPresenter(tabId, frameId, msg.active)) {
          chatEligibilityByTab.delete(tabId);
          const s = peekSession(tabId);
          if (s) notifyPopup(s);
        }
        sendResponse({ ok: true, pageUrl: sender.tab?.url });
        return;
      case 'query-chat-availability':
        sendResponse({ enabled: canOpenChat(tabId) });
        return;
      case 'chat-input-request':
        if (tabId != null && frameId !== 0 && canOpenChat(tabId)) {
          sendToHudPresenter(tabId, msg);
        }
        return;
      case 'hud-fullscreen':
        if (tabId != null && frameId === hudPresenterFrame(tabId) && typeof msg.fullscreen === 'boolean') {
          const enabled = msg.fullscreen && peekSession(tabId)?.connected === true;
          chatEligibilityByTab.set(tabId, { frameId, enabled });
          void browser.tabs.sendMessage(tabId, { kind: 'hud-fullscreen', fullscreen: enabled }).catch(() => {});
        }
        return;
      case 'connect': {
        if (tabId == null) { sendResponse({ ok: false, error: 'no tab' }); return; }
        const s = getSession(tabId);
        cancelReconnect(s); // явное подключение — начинаем backoff заново
        connect(s, msg.room, msg.serverUrl, sender.tab?.url ?? '').then(sendResponse)
          .catch(() => sendResponse({ ok: false, error: 'CONNECT_FAILED' }));
        return true; // ответ асинхронный
      }
      case 'disconnect': {
        if (tabId != null) {
          chatEligibilityByTab.delete(tabId);
          void browser.tabs.sendMessage(tabId, { kind: 'hud-fullscreen', fullscreen: false }).catch(() => {});
        }
        if (tabId == null) { sendResponse({ ok: true }); return; }
        const s = peekSession(tabId);
        if (s) { disconnect(s); forgetSession(tabId); }
        void cancelStoredRecovery(tabId).then(() => sendResponse({ ok: true }));
        return true;
      }
      case 'get-diagnostics':
        sendResponse(diagnosticReport(tabId!=null?peekSession(tabId):undefined));return;
      case 'player-health': {
        if(tabId!=null){const s=peekSession(tabId)??(msg.health.candidates>0?getSession(tabId):undefined);if(s){if(s.protocolVersion!==2||msg.mediaEpoch===s.serverEpoch&&msg.mediaGeneration===s.generation)updatePlayerHealth(s,msg.health,frameId);sendResponse({epoch:s.serverEpoch,generation:s.generation});}}
        return;
      }
      case 'kick-peer': {
        const s=tabId!=null?peekSession(tabId):undefined;
        sendResponse({ok:!!s&&s.protocolVersion===2&&amHost(s)&&msg.target!==s.myConnId&&sendWire(s,{type:'KICK',target:msg.target})});return;
      }
      case 'undo-seek': {
        const s=tabId!=null?peekSession(tabId):undefined;
        sendResponse({ok:!!s&&s.protocolVersion===2&&s.undoUntil>Date.now()&&sendWire(s,{type:'UNDO'})});return;
      }
      case 'get-status':
        sendResponse(tabId != null ? (peekSession(tabId) ? statusSnapshot(peekSession(tabId)!) : emptySnapshot()) : emptySnapshot());
        return;
      case 'player-event':
        if (tabId != null) { const s = getSession(tabId); maybeResume(s); onPlayerEvent(s, msg, frameId); }
        return;
      case 'video-ready':
        if (tabId != null) {
          const s = getSession(tabId);
          if (s.navTransition) onNavigationVideoReady(s, msg, frameId);
          else if (msg.navigationId === undefined) {
            const source = s.navSource;
            if (source?.frameId === frameId && source.epoch === s.serverEpoch && source.generation === s.generation &&
                source.documentToken === msg.documentToken && msg.sourceToken &&
                (s.protocolVersion !== 2 || (msg.mediaEpoch === s.serverEpoch && msg.mediaGeneration === s.generation))) {
              source.token = msg.sourceToken;
            }
            onVideoReady(s, frameId);
          }
        }
        return;
      case 'nav-report':
        // Синхрон URL страницы (Фаза 2): только верхний фрейм. peekSession (без создания) —
        // nav-report шлётся на ВСЕХ страницах (all_urls); плодить сессии на каждой вкладке
        // нельзя. Нет сессии → нечего синхронизировать; baseline подхватится ре-репортом.
        if (tabId != null && frameId === 0) { const s = peekSession(tabId); if (s) { maybeResume(s); onNavReport(s, msg.url, msg.documentToken); } }
        return;
      case 'media-sig':
        // Синхрон серии/озвучки (Фаза 3): репорт из фрейма ПЛЕЕРА (Kodik-iframe, не обяз.
        // frameId 0). peekSession — сессия уже есть у подключённой вкладки (connect/player-event).
        if (tabId != null) { const s = peekSession(tabId); if (s) { maybeResume(s); onMediaSig(s, msg.sig, frameId); } }
        return;
      case 'media-apply-failed':
        // Content не смог применить выбор партнёра (нет такой озвучки/серии) — снимаем луп-гард
        // и чиним baseline; НЕ откатываем комнату (расхождение озвучек допустимо by design).
        if (tabId != null) { const s = peekSession(tabId); if (s) onMediaApplyFailed(s, msg.actualSig, msg.navigationId, frameId); }
        return;
      case 'buffering':
        if (tabId != null) onBuffering(getSession(tabId), msg, frameId);
        return;
      case 'beat':
        if (tabId != null) {
          const s = getSession(tabId);
          if (frameId === activePlayerFrame(s)) { maybeResume(s); onBeat(s, msg, frameId); }
        }
        return;
      case 'ad':
        if (tabId != null) onAd(getSession(tabId), msg, frameId);
        return;
      case 'notice': {
        // Локальный тост от плеера — только если у вкладки есть сессия (иначе нечего показывать).
        if (tabId != null) { const s = peekSession(tabId); if (s) notifyEvent(s, (msg as NoticeMsg).text); }
        return;
      }
      case 'set-mode':
        if (tabId != null) { const s = peekSession(tabId); if (s) setMode(s, msg as SetModeMsg); }
        sendResponse({ ok: true });
        return;
      case 'set-control':
        if (tabId != null) { const s = peekSession(tabId); if (s) setControl(s, msg as SetControlMsg); }
        sendResponse({ ok: true });
        return;
      case 'request-control':
        // Гость просит право; `from` вставит сервер, релей — только host'у. UI гейтит
        // показ кнопки (комната ≥3 без контроля); сервер дропнет, если мы host.
        if (tabId != null) { const s = peekSession(tabId); if (s) sendWire(s, { type: 'REQUEST_CONTROL' }); }
        sendResponse({ ok: true });
        return;
      case 'video-presence':
        // Любой фрейм сообщает, есть ли в нём <video>. Хаб агрегирует по вкладке и
        // пушит доступность в островок (frame 0) — чтобы он не всплывал на страницах без видео.
        if (tabId != null) {
          const s = peekSession(tabId);
          const previousFrame = s && activePlayerFrame(s);
          const present = msg.present && (!sender.tab?.url || isPlayerPage(sender.tab.url));
          onVideoPresence(tabId, frameId, present);
          if (s) {
            const selected = activePlayerFrame(s);
            s.frameId = selected;
            if (previousFrame !== selected || (!present && frameId === selected)) {
              updatePlayerHealth(s, emptyHealth(), selected);
            }
          }
        }
        return;
      case 'query-video':
        if (tabId != null && frameId === 0) beginAvailabilityDelivery(tabId);
        // Верхний фрейм при загрузке спрашивает: есть ли уже видео в этой вкладке
        // (дочерние фреймы могли отрепортить раньше, чем островок подписался на push).
        sendResponse({ available: tabId != null && (!sender.tab?.url || isPlayerPage(sender.tab.url)) && queryVideoAvailable(tabId) });
        return;
      case 'send-chat-message': {
        const session = tabId != null ? peekSession(tabId) : undefined;
        if (!session || session.chatSessionId !== msg.chatSessionId) {
          sendResponse({ ok: false, error: 'chat-disconnected' });
          return;
        }
        const result = onSendChatMessage(session, msg.text);
        if (result instanceof Promise) {
          void result.then(sendResponse, () => sendResponse({ ok: false, error: 'commandUnconfirmed' }));
          return true;
        }
        sendResponse(result);
        return;
      }
      case 'get-chat-log': {
        // островок при маунте подтягивает лог чата сессии (переживает ремаунт/перезагрузку).
        const session = tabId != null ? peekSession(tabId) : undefined;
        sendResponse({ entries: session?.chatLog ?? [], chatSessionId: session?.chatSessionId ?? '' });
        return;
      }

    }
  },
);

// Вкладка закрыта — гасим её сессию и карты (иначе утечёт сокет/состояние).
browser.tabs.onRemoved.addListener((tabId) => {
  chatEligibilityByTab.delete(tabId);
  forgetHudTab(tabId);
  forgetPrivateChatTab(tabId);
  const s = peekSession(tabId);
  if (s) { disconnect(s); forgetSession(tabId); }
  void cancelStoredRecovery(tabId);
  forgetTab(tabId);
});

/** Переключить соло/синхрон. Detach: перестаём применять/слать (гейтится в sync.ts),
 *  но остаёмся в комнате. Un-detach: шлём MODE, снапшот прилетит направленным STATE. */
function setMode(s: Session, msg: SetModeMsg): void {
  if (msg.detached) clearLegacyPlaybackHold(s);
  if (msg.detached && s.wait) sendToActiveFrame(s, { kind: 'room-hold', active: false, paused: s.wait.paused });
  s.detached = msg.detached;
  checkpointAcceptedSession(s);
  if (s.detached) interruptNavigation(s);
  sendWire(s, { type: 'MODE', detached: msg.detached });
  notifyPopup(s);
}

/** host выдаёт/забирает право управления участнику (иначе сервер всё равно дропнет). */
function setControl(s: Session, msg: SetControlMsg): void {
  if (!amHost(s)) return;
  sendWire(s, { type: 'CONTROL', action: msg.action, target: msg.target });
}

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    // PING (а не BEAT) по всем связанным сессиям — keepalive не должен вызывать ложную
    // коррекцию дрейфа. Сервер PING поглощает и не релеит. Тем же тиком — watchdog.
    let anyConnected = false;
    for (const s of allSessions()) {
      if (s.connected) { sendWire(s, { type: 'PING', ts: Date.now() }); anyConnected = true; }
      checkWatchdog(s);
      checkIdle(s); // тем же тиком (~30с) — авто-дисконнект простаивающей паузы
      checkpointAcceptedSession(s);
    }
    if (!anyConnected) void browser.alarms.clear(KEEPALIVE_ALARM); // некого пинговать
    return;
  }
  if (alarm.name === RECONNECT_ALARM) {
    // Персистентный фолбэк: дожать реконнект каждой нуждающейся сессии (setTimeout мог
    // потеряться при выгрузке SW). Аларм гасим, когда реконнект не нужен НИКОМУ.
    let anyPending = false;
    for (const s of allSessions()) {
      reconnectTick(s);
      // idle-закрытые не считаем ожидающими — их возвращает активность, не таймер.
      if (!s.intentionalClose && !s.idleClosed && s.autoConnect && s.room && !s.connected) anyPending = true;
    }
    if (!anyPending) void browser.alarms.clear(RECONNECT_ALARM);
    return;
  }
});

// Тумблер на иконке расширения: показывает/скрывает островок (overlayEnabled);
// content-скрипты реагируют через storage.onChanged.
browser.action.onClicked.addListener(async () => {
  const s = await loadSettings();
  await saveSettings({ overlayEnabled: !s.overlayEnabled });
});

/** Отразить состояние островка на иконке (бейдж «off» когда скрыт). */
async function syncActionBadge(): Promise<void> {
  try {
    const s = await loadSettings();
    await browser.action.setBadgeText({ text: s.overlayEnabled ? '' : '×' });
    await browser.action.setTitle({
      title: `SyncWatch — ${translate(s.language, s.overlayEnabled ? 'hidePanel' : 'showPanel')}`,
    });
  } catch { /* action API недоступно — пропускаем */ }
}

// Авто-подключение теперь per-tab: инвайт-хэш во вкладке (invite.ts) или ручной «Подключиться».
// Глобального «подключить весь браузер к одной комнате» больше нет (сессии независимы).
browser.runtime.onInstalled.addListener(() => { void syncActionBadge(); });
browser.runtime.onStartup.addListener(() => { void syncActionBadge(); });
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) void syncActionBadge();
});
void restoreAcceptedSessions();
void syncActionBadge(); // при инициализации service worker
void migrateSettings();
void browser.alarms.clear('syncwatch-presence');

// WebSocket keeps the active worker alive; alarms remain the transport fallback.
setInterval(()=>{for(const s of allSessions())checkCommandReceipts(s);},1000);

// A reloaded document must not inherit the previous player's ready flag.
browser.tabs.onUpdated.addListener((tabId, change) => {
  const s = peekSession(tabId);
  if (s && change.url) cancelRecoveryOnNavigation(s, change.url);
  if (change.status !== 'loading') return;
  resetTabFrames(tabId);
  if (s) {
    s.frameId = 0;
    updatePlayerHealth(s, emptyHealth(), activePlayerFrame(s));
  }
});
