import type { ChatEntry, StatusSnapshot } from '../shared/messages';
import { wakeSurface } from './hud-layer';
import { promoteNativeFullscreen } from './native-fullscreen';
import { PrivateChatFrame } from './private-chat-frame';
export { mergeChatEntries, chatEntryKey, CHAT_STYLES } from './chat-view';

/** Parent owns geometry and focus routing only; all chat text stays in extension-origin frames. */
export class OverlayChat {
  private frame:PrivateChatFrame;
  private connected=false;
  private fullscreen=false;
  private previous:HTMLElement|null=null;
  private focusEpoch=0;
  private controller=new AbortController();
  private surface:HTMLElement;
  constructor(private shadow:ShadowRoot,_hint:(text:string)=>void){
    this.surface=shadow.getElementById('chat-window')!;
    this.frame=new PrivateChatFrame(shadow.getElementById('private-chat')!,'chat',active=>{
      if(active){this.surface.dataset.composing='true';wakeSurface(this.surface);}
      else {this.focusEpoch++;delete this.surface.dataset.composing;if(shadow.activeElement===this.frame.frame){this.frame.frame.blur();this.previous?.focus({preventScroll:true});}this.previous=null;}
    });
    window.addEventListener('keydown',event=>{
      if(!event.isTrusted || !this.connected || !this.fullscreen || event.key!=='Enter' || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)return;
      if(event.composedPath().some(node=>node instanceof HTMLElement&&(node.isContentEditable||/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(node.tagName))))return;
      event.preventDefault();event.stopImmediatePropagation();this.openInput();
    },{capture:true,signal:this.controller.signal});
  }
  loadLog():void {}
  onChat(_entry:ChatEntry):void {wakeSurface(this.surface);}
  setStatus(status:StatusSnapshot|null):void {this.connected=!!status?.connected;}
  setFullscreen(value:boolean):void {this.fullscreen=value;this.frame.setFullscreen(value);}
  setLanguage():void {}
  openInput():void {
    if(!this.connected)return;
    const active=this.shadow.activeElement??document.activeElement;
    this.previous=active instanceof HTMLElement&&active!==this.frame.frame?active:null;
    wakeSurface(this.surface);
    const epoch=++this.focusEpoch;
    void promoteNativeFullscreen().then(()=>{if(epoch===this.focusEpoch&&this.frame.frame.isConnected)this.frame.focus();});
    this.frame.focus();
  }
  destroy():void {this.focusEpoch++;this.controller.abort();this.frame.destroy();}
}
