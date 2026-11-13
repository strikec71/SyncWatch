import type { ChatEntry } from '../shared/messages';
import { PrivateChatFrame } from './private-chat-frame';
export { captionLifetime, CAPTION_STYLES } from './caption-view';
export class ChatBubbles {
  private frame:PrivateChatFrame;
  constructor(shadow:ShadowRoot){this.frame=new PrivateChatFrame(shadow.getElementById('captions')!,'captions');}
  push(_entry:ChatEntry):void {}
  destroy():void {this.frame.destroy();}
}
