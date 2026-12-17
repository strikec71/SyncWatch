import browser from '../shared/browser';
import { ChatView, CHAT_STYLES } from './chat-view';
import { CaptionView, CAPTION_STYLES } from './caption-view';
import { HUD_STYLES } from './hud-styles';
import { setLanguage, getLanguage, languageDirection, t } from '../shared/i18n';
import { loadSettings } from '../shared/settings';
import type { RuntimeMessage, StatusSnapshot } from '../shared/messages';
import { icon } from './hud-icons';

document.documentElement.style.background='transparent';
document.documentElement.style.colorScheme='dark';

// A check must not keep an otherwise idle Chrome service worker alive.
const REGISTRATION_CHECK_MS = 45_000;
const MAX_RETRY_MS = 30_000;
const isToken = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
type Registration = { ok?: boolean; role?: 'chat' | 'captions'; status?: StatusSnapshot };

let token = '', port: MessagePort | null = null, role: Registration['role'];
let registered = false, initializing = false, checking = false;
let checkTimer = 0, retryDelay = 2_000, statusVersion = 0;
let chat: ChatView | null = null, captions: CaptionView | null = null;
let status: StatusSnapshot | null = null;
const host=document.createElement('div'),shadow=host.attachShadow({mode:'closed'});document.body.append(host);
const send = (kind: string, extra: object = {}) => port?.postMessage({ kind, ...extra });
function updateStatus(next: StatusSnapshot): void {
  statusVersion++;
  if (status?.chatSessionId !== next.chatSessionId) captions?.clear();
  status = next;
  chat?.setStatus(next);
}

function scheduleRegistrationCheck(delay: number): void {
  window.clearTimeout(checkTimer);
  checkTimer = window.setTimeout(() => void checkRegistration(), delay);
}

function retryRegistration(): void {
  scheduleRegistrationCheck(retryDelay);
  retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
}

async function checkRegistration(): Promise<void> {
  if (!port || checking) return;
  if (!token) {
    port.postMessage({ kind: 'renew-registration' });
    retryRegistration();
    return;
  }
  checking = true;
  const observedStatus = statusVersion;
  try {
    const result = await browser.runtime.sendMessage({ kind: 'private-chat-register', token }) as Registration | undefined;
    if (!result?.ok || result.role !== role) {
      registered = false;
      token = '';
      port.postMessage({ kind: 'renew-registration' });
      retryRegistration();
      return;
    }
    if (!registered) {
      registered = true;
      const previousSession = status?.chatSessionId;
      if (result.status && observedStatus === statusVersion) updateStatus(result.status);
      if (previousSession === status?.chatSessionId) chat?.refreshHistory();
    }
    retryDelay = 2_000;
    scheduleRegistrationCheck(REGISTRATION_CHECK_MS);
  } catch {
    retryRegistration();
  } finally {
    checking = false;
  }
}

window.addEventListener('message', async event => {
  if (!event.isTrusted || event.source !== window.parent || port || initializing) return;
  const candidate = event.data?.token;
  const candidatePort = event.ports[0];
  if (event.data?.kind !== 'syncwatch-private-init' || !isToken(candidate) || !candidatePort) return;
  initializing = true;
  const observedStatus = statusVersion;
  try {
    const result = await browser.runtime.sendMessage({ kind: 'private-chat-register', token: candidate }) as Registration | undefined;
    if (!result?.ok || (result.role !== 'chat' && result.role !== 'captions')) {
      candidatePort.postMessage({ kind: 'registration-failed' });
      candidatePort.close();
      return;
    }
    registered = true;
    token = candidate;
    port = candidatePort;
    role = result.role;
    if (result.status && observedStatus === statusVersion) updateStatus(result.status);
    port.onmessage = message => {
      if (message.data?.kind === 'registration-token' && !token && isToken(message.data.token)) {
        token = message.data.token;
        scheduleRegistrationCheck(0);
        return;
      }
      if (message.data?.kind === 'focus') chat?.openInput();
      if (message.data?.kind !== 'mode' || !chat) return;
      const fullscreen = message.data.fullscreen === true;
      const compact = fullscreen && message.data.compact === true;
      chat.setFullscreen(fullscreen);
      shadow.getElementById('hud')!.toggleAttribute('data-compact-chat', compact);
      const log = shadow.getElementById('chatlog')!;
      log.style.minHeight = fullscreen ? '0px' : '48px';
      log.style.maxHeight = compact ? 'none' : `${Math.max(0, Math.min(146, message.data.maxLogHeight))}px`;
    };
    scheduleRegistrationCheck(REGISTRATION_CHECK_MS);
    shadow.innerHTML=`<style>${HUD_STYLES}${CHAT_STYLES}${CAPTION_STYLES}
    :host{display:block}#hud{position:relative;inset:auto}#chat-window{padding:0;border:0;background:transparent;pointer-events:auto}#chatlog{max-height:146px}#chat-form{margin-top:8px}#hud[data-fullscreen=false] #captions{position:relative;left:0;bottom:auto;transform:none;width:100%;height:300px;justify-content:flex-end}.chat-caption{font-size:clamp(20px,3.6vw,34px)}.frame-hint{font-size:11px;color:#d6d9de;min-height:0}#frame-notice:empty{display:none}
    #hud[data-compact-chat] #chat-window{display:flex;flex-direction:column;height:100dvh}
    #hud[data-compact-chat] #chatlog{flex:1}
    #hud[data-compact-chat] #chat-form{flex:none}
    #hud[data-compact-chat] #frame-notice{margin:2px 0 0;max-height:1.4em;overflow:auto}
    </style><div id="hud" data-fullscreen="false">${result.role==='chat'?`<section id="chat-window"><div id="chatlog"></div><form id="chat-form"><input id="chatinput" type="text" maxlength="200"><button id="chat-send" class="icon-button" type="submit">${icon('send')}</button></form><p id="frame-notice" class="frame-hint" role="status"></p></section>`:'<div id="captions" aria-hidden="true"></div>'}</div>`;
    if(result.role==='chat'){
      chat=new ChatView(shadow,text=>{shadow.getElementById('frame-notice')!.textContent=text;}, () => { if (registered) scheduleRegistrationCheck(0); });
      chat.setStatus(status);
      const size=()=>send('height',{height:Math.ceil(host.getBoundingClientRect().height)});
      new ResizeObserver(size).observe(host);size();
    }else captions=new CaptionView(shadow);
    localizeDocument();
    send('ready');
    void loadSettings().then(settings => {
      setLanguage(settings.language);
      localizeDocument();
      chat?.setLanguage();
    }).catch(() => {});
  } catch {
    if (!port) {
      candidatePort.postMessage({ kind: 'registration-failed' });
      candidatePort.close();
    }
  } finally {
    initializing = false;
  }
});
window.addEventListener('private-chat-focus',()=>send('focus',{active:true}));
window.addEventListener('private-chat-blur',()=>send('focus',{active:false}));
browser.runtime.onMessage.addListener((msg:RuntimeMessage)=>{
  if (msg.kind === 'status' && (registered || initializing || checking)) {
    updateStatus(msg);
  }
  if(!registered)return;
  if(msg.kind==='chat'&&msg.chatSessionId&&msg.chatSessionId===status?.chatSessionId){
    chat?.onChat(msg.entry);
    captions?.push(msg.entry);
  }
});
browser.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.settings){void loadSettings().then(s=>{setLanguage(s.language);localizeDocument();chat?.setLanguage();});}});

function localizeDocument():void {
  document.documentElement.lang=getLanguage();document.documentElement.dir=languageDirection(getLanguage());
  document.title=t(chat ? 'privateChat' : 'privateMessages');
  const hud=shadow.getElementById('hud');if(hud){hud.lang=getLanguage();hud.dir=languageDirection(getLanguage());}
}
