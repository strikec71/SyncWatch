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

let token='',port:MessagePort|null=null,registered=false,initializing=false,chat:ChatView|null=null,captions:CaptionView|null=null;
const host=document.createElement('div'),shadow=host.attachShadow({mode:'closed'});document.body.append(host);
const send=(kind:string,extra:object={})=>{if(token)port?.postMessage({kind,...extra});};
window.addEventListener('message',event=>{
  if(!event.isTrusted||event.source!==window.parent)return;
  if(event.data?.kind==='syncwatch-private-init'&&!registered&&!initializing&&typeof event.data.token==='string'&&/^[a-f0-9]{64}$/.test(event.data.token)){
    const candidate=event.data.token, candidatePort=event.ports[0];
    if(!candidatePort)return;
    initializing=true;
    void browser.runtime.sendMessage({kind:'private-chat-register',token:candidate}).then(async(response:unknown)=>{
      const result=response as {ok?:boolean;role?:'chat'|'captions';status?:StatusSnapshot}|undefined;
      if(!result?.ok||registered)return;
      registered=true;token=candidate;port=candidatePort;
      port.onmessage=message=>{if(message.data?.kind==='focus')chat?.openInput();if(message.data?.kind==='mode'){chat?.setFullscreen(message.data.fullscreen===true);const log=shadow.getElementById('chatlog');if(log&&Number.isFinite(message.data.maxLogHeight)){log.style.minHeight=message.data.fullscreen?'0px':'48px';log.style.maxHeight=`${Math.max(0,Math.min(146,message.data.maxLogHeight))}px`;}};};
      port.start();setLanguage((await loadSettings()).language);localizeDocument();
      shadow.innerHTML=`<style>${HUD_STYLES}${CHAT_STYLES}${CAPTION_STYLES}
      :host{display:block}#hud{position:relative;inset:auto}#chat-window{padding:0;border:0;background:transparent;pointer-events:auto}#chatlog{max-height:146px}#chat-form{margin-top:8px}#hud[data-fullscreen=false] #captions{position:relative;left:0;bottom:auto;transform:none;width:100%;height:300px;justify-content:flex-end}.chat-caption{font-size:clamp(20px,3.6vw,34px)}.frame-hint{font-size:11px;color:#d6d9de;min-height:0}#frame-notice:empty{display:none}
      </style><div id="hud" data-fullscreen="false">${result.role==='chat'?`<section id="chat-window"><div id="chatlog"></div><form id="chat-form"><input id="chatinput" type="text" maxlength="200"><button id="chat-send" class="icon-button" type="submit">${icon('send')}</button></form><p id="frame-notice" class="frame-hint" role="status"></p></section>`:'<div id="captions" aria-hidden="true"></div>'}</div>`;
      if(result.role==='chat'){
        chat=new ChatView(shadow,text=>{shadow.getElementById('frame-notice')!.textContent=text;});
        chat.setStatus(result.status??null);chat.loadLog();
        const size=()=>send('height',{height:Math.ceil(host.getBoundingClientRect().height)});
        new ResizeObserver(size).observe(host);size();
      }else captions=new CaptionView(shadow);
      localizeDocument();send('ready');
    }).catch(()=>{}).finally(()=>{initializing=false;});
  }

});
window.addEventListener('private-chat-focus',()=>send('focus',{active:true}));
window.addEventListener('private-chat-blur',()=>send('focus',{active:false}));
browser.runtime.onMessage.addListener((msg:RuntimeMessage)=>{
  if(!registered)return;
  if(msg.kind==='status')chat?.setStatus(msg);
  if(msg.kind==='chat'){chat?.onChat(msg.entry);captions?.push(msg.entry);}
});
browser.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.settings){void loadSettings().then(s=>{setLanguage(s.language);localizeDocument();chat?.setLanguage();});}});

function localizeDocument():void {
  document.documentElement.lang=getLanguage();document.documentElement.dir=languageDirection(getLanguage());
  document.title=t(registered&&chat ? 'privateChat' : 'privateMessages');
  const hud=shadow.getElementById('hud');if(hud){hud.lang=getLanguage();hud.dir=languageDirection(getLanguage());}
}
