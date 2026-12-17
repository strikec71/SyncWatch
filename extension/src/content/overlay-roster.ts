import type { StatusSnapshot } from '../shared/messages';
import { countLivePeers } from '../shared/protocol';

/** Pure permission view; server and background still enforce these rights. */
export interface RowControls {
  present: boolean;     // есть ли участник с таким id
  isSelf: boolean;      // это моя строка → бейдж «вы»
  isHost: boolean;      // → бейдж «хост»
  detached: boolean;    // участник в соло → бейдж «соло», строка приглушена
  hasControl: boolean;  // → тонкий маркер «управляет»
  showGrant: boolean;   // я host, комната ≥3, чужая строка → кнопка «Контроль»
  grantActive: boolean; // участник уже с контролем (тумблер = «забрать»)
  showRequest: boolean; // я не-host гость в ≥3 без контроля, своя строка → «Запросить»
}

export function decideRowControls(snapshot: StatusSnapshot, rowId: number): RowControls {
  const peer = snapshot.peers.find((p) => p.id === rowId);
  const size = countLivePeers(snapshot.peers);
  const isSelf = rowId === snapshot.self;
  if (!peer) {
    return {
      present: false, isSelf, isHost: false, detached: false, hasControl: false,
      showGrant: false, grantActive: false, showRequest: false,
    };
  }
  // В комнате ≤2 контроль симметричен — тумблер/запрос не показываем.
  const showGrant = snapshot.amHost && size >= 3 && !isSelf && !peer.reconnecting;
  const showRequest = isSelf && !snapshot.amHost && size >= 3 && !peer.hasControl && !peer.reconnecting;
  return {
    present: true,
    isSelf,
    isHost: peer.isHost,
    detached: peer.detached,
    hasControl: peer.hasControl,
    showGrant,
    grantActive: peer.hasControl,
    showRequest,
  };
}
