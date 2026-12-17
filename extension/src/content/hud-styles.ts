/** Shared transparent HUD geometry, typography, states and motion tokens. */
export const HUD_STYLES = `
:host {
  all:initial;
  color-scheme:dark;
  --ink:#fff;
  --muted:#c1c3c8;
  --line:rgba(255,255,255,.24);
  --strong-line:rgba(255,255,255,.58);
  --surface:rgba(7,9,13,.8);
  --success:#91e8b1;
  --solo:#f3ce7d;
  --ease-out:cubic-bezier(.23,1,.32,1);
  font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  font-size:13px;
  color:var(--ink)
}
* {
  box-sizing:border-box
}
[hidden] {
  display:none!important
}
button,input,select {
  font:inherit
}
button,select {
  cursor:pointer
}
button {
  color:var(--ink)
}
button:disabled {
  opacity:.4;
  cursor:not-allowed
}
button:focus-visible,select:focus-visible,input:focus-visible {
  outline:2px solid #fff;
  /* Keep the ring inside the control: private-chat iframe edges clip outer outlines. */
  outline-offset:-2px
}
::selection {
  background:#fff;
  color:#080a0e
}
button,input,select {
  -webkit-tap-highlight-color:transparent
}
.icon {
  flex:none;
  vertical-align:middle;
  width:18px;
  height:18px
}
#hud {
  position:fixed;
  inset:0;
  pointer-events:none;
  color:var(--ink);
  font-family:inherit;
  line-height:1.4
}
.shell {
  position:absolute;
  right:24px;
  top:24px;
  width:356px;
  max-width:calc(100vw - 32px);
  max-height:calc(100dvh - 48px);
  overflow:auto;
  scrollbar-width:thin;
  scrollbar-color:rgba(255,255,255,.3) transparent;
  background:var(--surface);
  border:1px solid var(--line);
  border-radius:14px;
  pointer-events:auto;
  display:flex;
  flex-direction:column;
  isolation:isolate
}
.hud-surface {
  position:relative;
  pointer-events:auto;
  opacity:1;
  transition:opacity 250ms var(--ease-out)
}
#hud[data-fullscreen=true] .hud-surface[data-sleeping=true] {
  opacity:0;
  pointer-events:none
}
.shell .hud-surface {
  padding:18px
}
.shell .hud-surface+.hud-surface {
  border-top:1px solid rgba(255,255,255,.12)
}
.brandbar {
  display:flex;
  align-items:center;
  gap:9px;
  margin-bottom:24px;
  user-select:none
}
.brandmark {
  width:25px;
  height:25px
}
.brand {
  font-weight:650;
  font-size:16px;
  letter-spacing:-.4px;
  flex:1
}
.icon-button {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:32px;
  height:32px;
  border:1px solid transparent;
  border-radius:6px;
  background:transparent;
  padding:0;
  transition:background 150ms ease,transform 120ms var(--ease-out)
}
.icon-button[aria-expanded=true] {
  border-color:var(--line)
}
#language {
  font-size:11px;
  font-weight:650;
  letter-spacing:.2px;
  color:#fff;
  background:transparent;
  border:1px solid var(--line);
  border-radius:5px;
  padding:0 5px;
  height:30px;
  min-width:64px;
  max-width:112px
}
#language option {
  background:#101216;
  color:#fff
}
.room-state {
  display:flex;
  align-items:flex-start;
  gap:11px;
  margin-bottom:20px
}
.state-light {
  width:8px;
  height:8px;
  flex:none;
  margin-top:8px;
  background:#969ba5;
  border-radius:50%
}
.room-state[data-state=connected] .state-light {
  background:var(--success)
}
.room-state[data-state=error] .state-light {
  background:var(--solo)
}
.room-state h1 {
  font-size:22px;
  font-weight:550;
  letter-spacing:-.7px;
  line-height:1.2;
  margin:0
}
.room-state p {
  margin:5px 0 0;
  color:var(--muted);
  font-size:12px
}
#room:placeholder-shown { font-family:inherit;letter-spacing:normal; }
#hud[dir=rtl] #room:placeholder-shown { direction:rtl; }
.peer-name,.chat-name,.caption-name { unicode-bidi:isolate; }
.room-code-label {
  display:block;
  font-size:12px;
  color:var(--muted);
  margin-bottom:7px
}
input {
  width:100%;
  min-width:0;
  color:#fff;
  caret-color:#fff;
  background:transparent;
  border:1px solid var(--line);
  border-radius:6px;
  padding:10px 11px;
  line-height:1.3;
  font-size:13px;
  transition:border-color 150ms ease
}
input::placeholder {
  color:#b6b8c0;
  opacity:1
}
input[aria-invalid=true] {
  border-color:var(--solo)
}
input:disabled {
  color:#c1c3c8;
  opacity:.7
}
#room {
  font-family:ui-monospace,'SF Mono',Consolas,monospace;
  font-size:15px;
  letter-spacing:1.2px;
  direction:ltr;
  text-align:start;
  min-height:42px
}
.actions {
  display:flex;
  gap:8px;
  flex-wrap:wrap;
  margin-top:10px
}
.btn {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:7px;
  min-height:38px;
  border-radius:6px;
  border:1px solid var(--line);
  background:transparent;
  color:#fff;
  padding:9px 11px;
  font-size:12px;
  font-weight:550;
  overflow-wrap:anywhere;
  min-width:0;
  line-height:1.35;
  transition:background 150ms ease,border-color 150ms ease,transform 120ms var(--ease-out)
}
.actions .btn {
  flex:1
}
.btn.primary {
  background:#fff;
  border-color:#fff;
  color:#080a0e
}
.btn.quiet {
  border-color:transparent
}
.btn .icon {
  width:16px;
  height:16px
}
.invite-row {
  display:flex;
  gap:8px;
  margin-top:9px
}
.invite-row .btn {
  flex:1
}
#mode {
  font-size:12px
}
#mode[data-solo=true] {
  color:var(--solo)
}
.error-line {
  font-size:12px;
  color:var(--solo);
  margin:8px 0 0;
  overflow-wrap:anywhere
}
.settings-form {
  margin-top:18px;
  padding-top:16px;
  border-top:1px solid var(--line);
  display:grid;
  gap:13px
}
.field-label {
  display:grid;
  gap:6px;
  color:var(--muted);
  font-size:12px
}
.check-label {
  display:flex;
  align-items:center;
  gap:8px;
  font-size:12px;
  line-height:1.4
}
.check-label input {
  width:15px;
  height:15px;
  accent-color:#fff
}
.settings-form .btn {
  width:100%
}
.surface-title {
  display:flex;
  align-items:center;
  gap:8px;
  margin-bottom:13px
}
.surface-title h2 {
  font-size:13px;
  font-weight:550;
  margin:0;
  flex:1
}
.count {
  font-variant-numeric:tabular-nums;
  font-size:12px;
  color:var(--muted)
}
.participant-list {
  max-height:220px;
  overflow-y:auto;
  scrollbar-width:thin;
  display:flex;
  flex-direction:column;
  gap:10px
}
.participant {
  display:flex;
  align-items:center;
  gap:8px;
  min-height:27px;
  flex-wrap:wrap
}
.peer-status {
  width:5px;
  height:5px;
  border-radius:50%;
  background:var(--success);
  flex:none
}
.participant[data-solo=true] .peer-status {
  background:var(--solo)
}
.peer-name {
  flex:1;
  min-width:30px;
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  font-size:13px
}
.peer-mode {
  font-size:10px;
  color:var(--success)
}
.participant[data-solo=true] .peer-mode {
  color:var(--solo)
}
.peer-crown {
  width:14px;
  height:14px
}
.peer-action {
  margin-inline-start:auto;
  font-size:10px;
  min-height:26px;
  padding:4px 7px
}
.peer-you {
  color:var(--muted);
  font-size:11px
}
.empty-people {
  font-size:12px;
  color:var(--muted);
  margin:0
}
#chat-window .surface-title {
  margin-bottom:5px
}
.chat-hint {
  display:none;
  color:var(--muted);
  font-size:10px;
  margin:9px 0 0
}
#chat-send {
  width:38px;
  flex:none;
  border-color:var(--line)
}
#pause-status {
  position:absolute;
  left:50%;
  top:30%;
  transform:translate(-50%,-50%);
  width:min(70vw,720px);
  text-align:center;
  color:#fff;
  pointer-events:none;
  text-shadow:0 2px 4px #000,0 0 2px #000;
  opacity:1;
  transition:opacity 200ms var(--ease-out)
}
#pause-status .status-icon {
  display:block;
  width:32px;
  height:32px;
  margin:0 auto 12px
}
#pause-text {
  display:block;
  font-size:clamp(20px,2.4vw,36px);
  font-weight:500;
  letter-spacing:-.6px;
  line-height:1.25;
  overflow-wrap:anywhere
}
#pause-detail {
  display:block;
  margin-top:9px;
  color:#e0e2e5;
  font-size:13px;
  font-variant-numeric:tabular-nums
}
#captions {
  position:absolute;
  left:50%;
  bottom:23%;
  transform:translateX(-50%);
  width:min(68vw,900px)
}
#toasts {
  position:absolute;
  top:24px;
  left:50%;
  transform:translateX(-50%);
  width:min(360px,calc(100vw - 32px));
  display:flex;
  flex-direction:column;
  gap:9px;
  pointer-events:none
}
.toast {
  position:relative;
  padding:13px 38px 15px 14px;
  border:1px solid var(--line);
  border-radius:8px;
  background:rgba(7,9,13,.9);
  color:#fff;
  overflow:hidden;
  pointer-events:auto;
  font-size:12px;
  line-height:1.45;
  opacity:1;
  transform:translateY(0);
  transition:opacity 200ms var(--ease-out),transform 200ms var(--ease-out)
}
.toast[data-error=true] {
  border-color:rgba(243,206,125,.65)
}
.toast.leaving {
  opacity:0;
  transform:translateY(-4px)
}
.toast .icon-button {
  position:absolute;
  right:4px;
  top:5px;
  width:27px;
  height:27px
}
.toast-progress {
  position:absolute;
  bottom:0;
  left:0;
  right:0;
  height:2px;
  background:rgba(255,255,255,.8);
  transform-origin:left center;
  transform:scaleX(1);
  pointer-events:none
}
.toast-text {
  overflow-wrap:anywhere
}
.copy-link {
  display:block;
  width:100%;
  margin-top:10px;
  font-size:11px
}
#hud[data-fullscreen=true] .shell {
  display:contents;
  background:transparent;
  border:0
}
#hud[data-fullscreen=true] .hud-surface {
  position:absolute;
  padding:18px;
  border:0;
  background:var(--surface);
  border-radius:10px;
  max-width:calc(100vw - 32px);
  max-height:calc(100dvh - 160px);
  overflow:auto;
  scrollbar-width:thin
}
#hud[data-fullscreen=true] #controls {
  top:80px;
  right:24px;
  width:316px;
  border:1px solid var(--line);
  border-radius:10px
}
#hud[data-fullscreen=true] #people-window {
  top:80px;
  left:28px;
  width:250px;
  padding:18px;
  text-shadow:0 1px 3px #000
}
#hud[data-fullscreen=true] #chat-window {
  bottom:96px;
  left:28px;
  width:340px;
  max-height:35dvh;
  border:1px solid var(--line);
  border-radius:9px
}
#hud[data-fullscreen=true] .chat-hint {
  display:block
}
#hud[data-fullscreen=true] #chatlog {
  max-height:17dvh
}
#hud[data-fullscreen=true] .brandbar {
  margin-bottom:20px
}
#hud[data-fullscreen=true] .room-state h1 {
  font-size:21px
}
#hud[data-fullscreen=true] .participant-list {
  max-height:27dvh
}
@media(hover:hover) and (pointer:fine) {
  .btn:not(:disabled):hover,.icon-button:not(:disabled):hover {
    background:rgba(255,255,255,.1);
    border-color:var(--strong-line)
  }
  .btn.primary:not(:disabled):hover {
    background:#e2e4e7;
    color:#080a0e
  }
  #language:hover {
    border-color:#fff
  }
}
.btn:not(:disabled):active,.icon-button:active {
  transform:scale(.97)
}
@media(max-width:760px) {
  #toasts {
    left:16px;
    transform:none;
    top:auto;
    bottom:18px;
    width:min(320px,calc(100vw - 32px))
  }
  #hud[data-fullscreen=true] #controls {
    top:64px;
    right:16px;
    width:280px
  }
  #hud[data-fullscreen=true] #people-window {
    top:64px;
    left:16px;
    width:min(210px,calc(100vw - 330px))
  }
  #hud[data-fullscreen=true] #chat-window {
    left:16px;
    bottom:80px;
    width:min(320px,calc(100vw - 32px))
  }
  #hud[data-fullscreen=true] #toasts {
    top:auto;
    bottom:16px;
    left:auto;
    right:16px
  }
  #captions {
    width:85vw;
    bottom:24%
  }
}
@media(max-width:560px) {
  .shell {
    top:16px;
    right:16px;
    max-height:calc(100dvh - 32px)
  }
  #hud[data-fullscreen=true] #controls {
    width:min(280px,calc(100vw - 32px));
    max-height:calc(50dvh - 80px)
  }
  #hud[data-fullscreen=true] #people-window {
    top:calc(50dvh + 8px);
    left:16px;
    width:calc(100vw - 32px);
    max-height:12dvh
  }
  #hud[data-fullscreen=true] .participant-list {
    max-height:12dvh
  }
  #hud[data-fullscreen=true] #pause-status {
    top:46%;
    width:90vw
  }
  #pause-status {
    width:90vw;
    top:48%
  }
  #captions {
    bottom:27%
  }
  #toasts {
    bottom:16px
  }
  #hud[data-fullscreen=true] #chat-window {
    max-height:22dvh
  }
  #hud[data-fullscreen=true] #chatlog {
    max-height:9dvh
  }
}
@media(max-height:480px) {
  #hud[data-fullscreen=true] {
    --compact-hud-top:32px;
    --compact-chat-bottom:48px;
    --compact-chat-height:clamp(110px,32dvh,154px);
    --compact-chat-top:calc(100dvh - var(--compact-chat-bottom) - var(--compact-chat-height));
  }
  #hud[data-fullscreen=true] #controls,
  #hud[data-fullscreen=true] #people-window {
    top:var(--compact-hud-top);
    padding:10px;
  }
  #hud[data-fullscreen=true] #controls {
    max-height:calc(100dvh - var(--compact-hud-top) - var(--compact-chat-bottom));
  }
  #hud[data-fullscreen=true] #people-window {
    display:flex;
    flex-direction:column;
    max-height:calc(var(--compact-chat-top) - var(--compact-hud-top) - 8px);
    overflow:hidden;
  }
  #hud[data-fullscreen=true] .participant-list {
    max-height:none;
    min-height:0;
  }
  #hud[data-fullscreen=true] #chat-window {
    display:flex;
    flex-direction:column;
    bottom:var(--compact-chat-bottom);
    height:var(--compact-chat-height);
    max-height:none;
    padding:10px;
    overflow:hidden;
  }
  #hud[data-fullscreen=true] :is(#people-window,#chat-window) .surface-title {
    flex:none;
    margin-bottom:6px;
  }
  #hud[data-fullscreen=true] #private-chat {
    --private-chat-height:100%;
    flex:1;
    min-height:0;
  }
}
@media(max-width:640px) and (max-height:480px) {
  #hud[data-fullscreen=true] #controls {
    max-width:calc(50vw - 20px);
  }
  #hud[data-fullscreen=true] :is(#people-window,#chat-window) {
    width:calc(50vw - 20px);
  }
}
@media(max-width:440px) and (max-height:480px) {
  #hud[data-fullscreen=true] #controls {
    width:280px;
    max-width:calc(100vw - 32px);
    max-height:calc(33dvh - var(--compact-hud-top) - 8px);
  }
  #hud[data-fullscreen=true] #people-window {
    top:33dvh;
    max-height:calc(var(--compact-chat-top) - 33dvh - 8px);
  }
  #hud[data-fullscreen=true] :is(#people-window,#chat-window) {
    width:calc(100vw - 32px);
  }
}
@media(prefers-reduced-motion:reduce) {
  .hud-surface,.toast,#pause-status,.btn,.icon-button {
    transition-duration:150ms
  }
  .btn:active,.icon-button:active {
    transform:none
  }
}
#hud[data-fullscreen=false][data-minimized=true] .shell { width:240px; }
#hud[data-fullscreen=false][data-minimized=true] #controls > :not(.brandbar),
#hud[data-fullscreen=false][data-minimized=true] #people-window,
#hud[data-fullscreen=false][data-minimized=true] #chat-window,
#hud[data-fullscreen=false][data-minimized=true] #language,
#hud[data-fullscreen=false][data-minimized=true] #settings-toggle { display:none; }
#hud[data-fullscreen=false][data-minimized=true] .brandbar { margin-bottom:0; }
#hud[data-fullscreen=true] #minimize { display:none; }
.brandbar,.surface-title { cursor:grab; touch-action:none; }

.hud-surface:focus-within {
  transition:none
}
#hud[data-fullscreen=false] #captions {
  left:calc((100vw - 396px)/2);
  width:calc(100vw - 440px)
}
#hud[data-fullscreen=false] #pause-status {
  left:calc((100vw - 396px)/2);
  width:calc(100vw - 440px)
}
@media(max-width:560px) {
  #hud[data-fullscreen=false] .shell {
    max-height:55dvh
  }
  #hud[data-fullscreen=false] #pause-status {
    left:50%;
    top:64dvh;
    width:90vw
  }
  #hud[data-fullscreen=false] #captions {
    left:50%;
    width:90vw;
    bottom:11dvh
  }
}

.player-health{margin:5px 0;color:var(--muted,#a7afbd);font-size:12px;line-height:1.45;overflow-wrap:anywhere}
.diagnostic-details{font-size:12px;line-height:1.5;margin-top:8px}.diagnostic-details summary{cursor:pointer;padding:5px 0}.diagnostic-details summary:focus-visible{outline:2px solid white;outline-offset:3px}
`;
