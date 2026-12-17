import { LANGUAGES } from '../shared/languages';
import { HUD_STYLES } from './hud-styles';
import { icon } from './hud-icons';
import { CHAT_STYLES } from './overlay-chat';
import { CAPTION_STYLES } from './chat-bubbles';

export const TEMPLATE = `
<style>
${HUD_STYLES}
${CHAT_STYLES}
${CAPTION_STYLES}
</style>
<div id="hud" data-fullscreen="false">
  <div class="shell" id="shell">
    <section class="hud-surface hud-transform" id="controls" aria-label="Room controls">
      <header class="brandbar" id="drag-handle">${icon('mark','brandmark')}<span class="brand">SyncWatch</span>
        <select id="language" aria-label="Language">${LANGUAGES.map(item => `<option value="${item.code}" lang="${item.code}">${item.name}</option>`).join('')}</select>
        <button class="icon-button" id="settings-toggle" type="button" data-title="settings" aria-expanded="false" aria-controls="settings-form">${icon('settings')}</button>
        <button class="icon-button" id="minimize" type="button" data-title="hidePanel" aria-expanded="true">${icon('minus')}</button>
      </header>
      <div class="room-state" id="room-state" data-state="disconnected"><span class="state-light"></span><div><h1 id="status-title" role="status" aria-live="polite"></h1><p id="status-detail"></p></div></div>
      <p id="player-status" class="player-health" role="status" aria-live="polite"></p>
      <p id="wait-status" class="player-health" role="timer" hidden></p>
      <div id="wait-announcement" role="status" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)"></div>
      <label class="room-code-label" for="room" data-i18n="roomCode"></label>
      <input id="room" dir="ltr" type="text" maxlength="20" autocomplete="off" spellcheck="false" data-placeholder="roomCode" />
      <p class="error-line" id="room-error" role="alert" hidden></p>
      <div class="actions"><button class="btn" id="create" type="button">${icon('plus')}<span data-i18n="create"></span></button><button class="btn primary" id="connect" type="button">${icon('join')}<span data-i18n="connect"></span></button><button class="btn" id="disconnect" type="button" hidden>${icon('leave')}<span data-i18n="disconnect"></span></button></div>
      <div class="invite-row"><button class="btn" id="invite" type="button" disabled>${icon('invite')}<span data-i18n="invite"></span></button><button class="btn quiet" id="mode" type="button" hidden>${icon('solo')}<span id="mode-label"></span></button></div>
      <form class="settings-form" id="settings-form" hidden>
        <label class="field-label"><span data-i18n="deviceName"></span><input id="device-name" dir="auto" type="text" maxlength="40" autocomplete="off" /></label>
        <label class="field-label"><span data-i18n="server"></span><input id="server" dir="ltr" type="url" placeholder="wss://…" autocomplete="off" spellcheck="false" /></label>
        <label class="field-label"><span data-i18n="drift"></span><input id="drift" type="number" min="0.1" max="10" step="0.1" /></label>
        <label class="check-label"><input id="auto" type="checkbox" /><span data-i18n="autoConnect"></span></label>
        <button class="btn" id="settings-save" type="submit">${icon('check')}<span data-i18n="save"></span></button>
        <details class="diagnostic-details"><summary data-i18n="diagnostics"></summary><p id="player-capabilities" class="player-health"></p><button class="btn quiet" id="copy-diagnostics" type="button"><span data-i18n="copyDiagnostics"></span></button></details>
      </form>
    </section>
    <section class="hud-surface hud-transform" id="people-window" aria-label="Participants"><header class="surface-title">${icon('people')}<h2 data-i18n="participants"></h2><span class="count" id="peer-count">0</span></header><div class="participant-list" id="roster"></div></section>
    <section class="hud-surface hud-transform" id="chat-window" aria-label="Chat"><header class="surface-title"><h2 data-i18n="chat"></h2></header><div id="private-chat"></div></section>
  </div>
  <div id="pause-status" hidden><span id="pause-symbol">${icon('pause','status-icon')}</span><span id="pause-text"></span><span id="pause-detail"></span></div>
  <div id="captions"></div>
  <div id="toasts" role="region" aria-label="Notifications"></div>
</div>`;
