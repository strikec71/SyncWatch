import browser from '../shared/browser';
import { t } from '../shared/i18n';
export class PrivateChatFrame {
  readonly frame=document.createElement('iframe');
  private token='';
  private ready=false;
  private loaded=false;
  private generation=0;
  private port:MessagePort|null=null;
  private destroyed=false;
  private fullscreen=false;
  private requestedFocus=false;
  private controller=new AbortController();
  constructor(container:HTMLElement,readonly role:'chat'|'captions',private focusState?:(active:boolean)=>void){
    const url=browser.runtime.getURL('chat.html');
    this.frame.src=url;
    this.frame.title=t(role==='chat'?'privateChat':'privateMessages');
    this.frame.style.cssText=`display:block;border:0;width:100%;height:${role==='chat'?100:300}px;background:transparent;color-scheme:dark;${role==='captions'?'pointer-events:none;':''}`;
    this.frame.setAttribute('allow','');
    const signal=this.controller.signal;
    window.addEventListener('resize',()=>this.send('mode'),{signal});
    this.frame.addEventListener('load',()=>{this.loaded=true;this.ready=false;this.requestToken();},{signal});
    container.append(this.frame);
  }
  private requestToken():void {
    const generation=++this.generation;
    void browser.runtime.sendMessage({kind:'private-chat-token',role:this.role}).then((response:unknown)=>{
      const token=(response as {token?:string}|undefined)?.token;
      if(typeof token!=='string')return;
      if(this.destroyed||generation!==this.generation){void browser.runtime.sendMessage({kind:'private-chat-release',token}).catch(()=>{});return;}
      this.token=token;this.initialize();
    }).catch(()=>{});
  }
  private initialize():void {
    if(!this.token||this.destroyed||!this.loaded)return;
    this.port?.close();const channel=new MessageChannel();this.port=channel.port1;
    channel.port1.onmessage=event=>{
      if(event.data?.kind==='ready'){this.ready=true;this.send('mode');if(this.requestedFocus)this.send('focus');}
      if(event.data?.kind==='height'&&this.role==='chat'&&Number.isFinite(event.data.height))this.frame.style.height=`${Math.max(48,Math.min(260,event.data.height))}px`;
      if(event.data?.kind==='focus'&&typeof event.data.active==='boolean'){if(!event.data.active)this.requestedFocus=false;this.focusState?.(event.data.active);}
    };
    this.frame.contentWindow?.postMessage({kind:'syncwatch-private-init',token:this.token},new URL(this.frame.src).origin,[channel.port2]);
  }
  private send(kind:'mode'|'focus'):void {if(this.ready)this.port?.postMessage({kind,fullscreen:this.fullscreen,maxLogHeight:this.fullscreen?Math.max(0,Math.min(146,innerHeight*(innerWidth<=560?.22:.35)-110)):146});}
  setFullscreen(value:boolean):void {this.fullscreen=value;this.send('mode');}
  focus():void {this.requestedFocus=true;this.frame.focus({preventScroll:true});this.send('focus');}
  destroy():void {this.destroyed=true;this.controller.abort();this.port?.close();this.frame.remove();if(this.token)void browser.runtime.sendMessage({kind:'private-chat-release',token:this.token}).catch(()=>{});}
}
