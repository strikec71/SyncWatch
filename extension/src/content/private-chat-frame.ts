import browser from '../shared/browser';
import { t } from '../shared/i18n';

const MAX_RETRY_MS = 30_000;
export class PrivateChatFrame {
  readonly frame=document.createElement('iframe');
  private token='';
  private ready=false;
  private loaded=false;
  private generation=0;
  private requesting=false;
  private initTimer=0;
  private initDelay=2_000;
  private port:MessagePort|null=null;
  private destroyed=false;
  private fullscreen=false;
  private requestedFocus=false;
  private controller=new AbortController();
  constructor(private container:HTMLElement,readonly role:'chat'|'captions',private focusState?:(active:boolean)=>void){
    const url=browser.runtime.getURL('chat.html');
    this.frame.src=url;
    this.frame.title=t(role==='chat'?'privateChat':'privateMessages');
    this.frame.style.cssText=`display:block;border:0;width:100%;height:${role==='chat'?'var(--private-chat-height,var(--private-chat-content-height,100px))':'300px'};background:transparent;color-scheme:dark;${role==='captions'?'pointer-events:none;':''}`;
    this.frame.setAttribute('allow','');
    const signal=this.controller.signal;
    window.addEventListener('resize',()=>this.send('mode'),{signal});
    this.frame.addEventListener('load', () => {
      this.generation++;
      this.port?.close();
      this.port = null;
      this.requesting = false;
      this.loaded = true;
      this.ready = false;
      this.initDelay = 2_000;
      this.initializeWithRetry();
    }, { signal });
    container.append(this.frame);
  }

  private initializeWithRetry(): void {
    window.clearTimeout(this.initTimer);
    if (this.ready || this.destroyed || !this.loaded || this.port) return;
    void this.requestToken();
    this.initTimer = window.setTimeout(() => this.initializeWithRetry(), this.initDelay);
    this.initDelay = Math.min(this.initDelay * 2, MAX_RETRY_MS);
  }

  private async requestToken(replyTo?: MessagePort): Promise<void> {
    if (this.requesting || this.destroyed) return;
    this.requesting = true;
    const generation = this.generation;
    try {
      const response = await browser.runtime.sendMessage({ kind: 'private-chat-token', role: this.role }) as { token?: string } | undefined;
      const token = response?.token;
      if (typeof token !== 'string') return;
      if (this.destroyed || generation !== this.generation) {
        void browser.runtime.sendMessage({ kind: 'private-chat-release', token }).catch(() => {});
        return;
      }
      this.token = token;
      if (replyTo) replyTo.postMessage({ kind: 'registration-token', token });
      else this.initialize();
    } catch { /* The next retry can run after the background becomes available. */ }
    finally {
      if (generation === this.generation) this.requesting = false;
    }
  }

  private initialize(): void {
    if (!this.frame.contentWindow) return;
    const channel = new MessageChannel();
    this.port = channel.port1;
    channel.port1.onmessage = event => {
      if (this.destroyed || this.port !== channel.port1) return;
      if (event.data?.kind === 'registration-failed' && !this.ready) {
        channel.port1.close();
        this.port = null;
        window.clearTimeout(this.initTimer);
        this.initTimer = window.setTimeout(() => this.initializeWithRetry(), this.initDelay);
        return;
      }
      if (event.data?.kind === 'ready') {
        this.ready = true;
        window.clearTimeout(this.initTimer);
        this.send('mode');
        if (this.requestedFocus) this.send('focus');
      }
      if (event.data?.kind === 'renew-registration' && this.ready) void this.requestToken(channel.port1);
      if(event.data?.kind==='height'&&this.role==='chat'&&Number.isFinite(event.data.height))this.frame.style.setProperty('--private-chat-content-height',`${Math.max(48,Math.min(260,event.data.height))}px`);
      if(event.data?.kind==='focus'&&typeof event.data.active==='boolean'){if(!event.data.active)this.requestedFocus=false;this.focusState?.(event.data.active);}
    };
    try {
      this.frame.contentWindow.postMessage({ kind: 'syncwatch-private-init', token: this.token }, new URL(this.frame.src).origin, [channel.port2]);
    } catch {
      channel.port1.close();
      this.port = null;
    }
  }
  private send(kind:'mode'|'focus'):void {
    if(!this.ready)return;
    if(kind==='focus'){this.port?.postMessage({kind});return;}
    const compact=this.fullscreen&&this.role==='chat'
      &&getComputedStyle(this.container).getPropertyValue('--private-chat-height').trim()==='100%';
    this.port?.postMessage({
      kind,
      fullscreen:this.fullscreen,
      compact,
      maxLogHeight:this.fullscreen?Math.max(0,Math.min(146,innerHeight*(innerWidth<=560?.22:.35)-110)):146,
    });
  }
  setFullscreen(value:boolean):void {this.fullscreen=value;this.send('mode');}
  focus():void {this.requestedFocus=true;this.frame.focus({preventScroll:true});this.send('focus');}
  destroy():void {this.destroyed=true;window.clearTimeout(this.initTimer);this.controller.abort();this.port?.close();this.frame.remove();if(this.token)void browser.runtime.sendMessage({kind:'private-chat-release',token:this.token}).catch(()=>{});}
}
