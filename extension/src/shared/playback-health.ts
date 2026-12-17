/** Diagnostic shapes intentionally exclude URLs, names, content, tokens and media IDs. */
export const PLAYER_STATES = ['searching','loading','ready','buffering','autoplay','unsupported'] as const;
export type PlayerState = typeof PLAYER_STATES[number];
export interface PlayerCapabilities { seek:boolean; rate:boolean; live:boolean; adDetection:boolean; selection:boolean; }
export interface PlayerHealth { state:PlayerState; adapter:string; candidates:number; ready:boolean; capabilities:PlayerCapabilities; }
export const emptyHealth = ():PlayerHealth => ({state:'searching',adapter:'generic',candidates:0,ready:false,capabilities:{seek:false,rate:false,live:false,adDetection:false,selection:false}});
export function parseHealth(raw:unknown):PlayerHealth|null {
  if(!raw||typeof raw!=='object')return null;
  const h=raw as Record<string,unknown>,c=h.capabilities as Record<string,unknown>|undefined;
  if(!PLAYER_STATES.includes(h.state as PlayerState)||!['generic','youtube','jutsu','jut.su','kodik','alloha','playerjs'].includes(String(h.adapter))||!Number.isInteger(h.candidates)||(h.candidates as number)<0||(h.candidates as number)>100||typeof h.ready!=='boolean'||!c)return null;
  const keys=['seek','rate','live','adDetection','selection'] as const;
  if(keys.some(k=>typeof c[k]!=='boolean'))return null;
  return {state:h.state as PlayerState,adapter:h.adapter as string,candidates:h.candidates as number,ready:h.ready,capabilities:Object.fromEntries(keys.map(k=>[k,c[k]])) as unknown as PlayerCapabilities};
}
