const nativeReplays=new WeakSet<Event>();
export function trustedHudEvent(event:Event):boolean {return event.isTrusted||nativeReplays.has(event);}
/** Only the isolated native-fullscreen gesture adapter may replay a specific click. */
export function replayNativeHudClick(target:HTMLElement):void {
  const event=new MouseEvent('click',{bubbles:true,cancelable:true,composed:true});
  nativeReplays.add(event);try{target.dispatchEvent(event);}finally{nativeReplays.delete(event);}
}
