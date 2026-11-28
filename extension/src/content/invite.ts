import { isValidRoomCode, normalizeRoomCode } from '../shared/room-code';
import { normalizeRelayUrl } from '../shared/security';
import { t } from '../shared/i18n';
export interface InviteCandidate {room:string;serverUrl?:string;}
/** A URL is an untrusted proposal. Never persist or connect until explicit approval in the widget. */
export function handleInvite(offer:(candidate:InviteCandidate)=>void,notify:(text:string,error?:boolean)=>void):void {
  if(window.top!==window)return;
  const params=new URLSearchParams(location.hash.slice(1));
  const named=document.querySelector('meta[name="application-name"][content="SyncWatch"]')?location.pathname.match(/^\/r\/([^/]+)\/?$/):null;
  let room=params.get('r')??params.get('syncwatch')??'';
  if(!room&&named){try{room=decodeURIComponent(named[1]);}catch{notify(t('codeInvalid'),true);return;}}
  if(!room)return;
  room=normalizeRoomCode(room);if(!isValidRoomCode(room)){notify(t('codeInvalid'),true);return;}
  const raw=params.get('s')?.trim()||(named?`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}`:undefined);
  const serverUrl=raw?normalizeRelayUrl(raw):undefined;
  if(raw&&!serverUrl){notify(t('serverInvalid'),true);return;}
  offer({room,...(serverUrl?{serverUrl}:{})});
  // Consume only our invite parameters; preserve unrelated anchors instead of exporting them.
  for(const key of ['r','syncwatch','s'])params.delete(key);
  history.replaceState(null,'',location.pathname+location.search+(params.size?'#'+params.toString():''));
}
