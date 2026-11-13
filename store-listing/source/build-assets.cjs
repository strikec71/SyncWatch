const fs=require('fs'),path=require('path');
const sharp=require('../../server/node_modules/sharp');
const root=path.resolve(__dirname,'..'),source=path.join(root,'source');
const esc=t=>t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const base=(w,h,body)=>Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#080b10"/>${body}</svg>`);
const text=(x,y,size,lines,color='#f4f5f6',weight=500)=>`<text x="${x}" y="${y}" fill="${color}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}">${lines.map((line,i)=>`<tspan x="${x}" dy="${i?size*1.22:0}">${esc(line)}</tspan>`).join('')}</text>`;
const mark=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h7l5 7-5 7H4l5-7-5-7Z"/><path d="m16 5 5 7-5 7"/></g>`;
const out=path.join(root,'assets');fs.mkdirSync(out,{recursive:true});
const crop=async(file,r,width)=>sharp(path.join(source,file)).extract(r).resize({width}).png().toBuffer();
async function save(file,layers,body){await sharp(base(1280,800,body)).composite(layers).removeAlpha().png().toFile(path.join(out,file));}
(async()=>{
 const panel=await crop('capture-windowed.png',{left:1060,top:24,width:356,height:546},356);
 await save('01-room.png',[{input:panel,left:848,top:152}],mark(64,55,1.5)+text(111,85,26,['SyncWatch'])+text(64,265,48,['Create a room.','Invite your group.'])+text(64,432,23,['Synchronized playback for up to 10 people.','Everyone watches the original video.'],'#b7bdc9')+text(64,699,20,['No server setup. No SyncWatch account.'],'#b7bdc9'));
 const controls=await crop('capture-fullscreen.png',{left:1100,top:24,width:316,height:319},316);
 const people=await crop('capture-fullscreen.png',{left:28,top:24,width:252,height:145},252);
 const chat=await crop('capture-fullscreen.png',{left:28,top:618,width:340,height:254},340);
 const captions=await crop('capture-fullscreen.png',{left:595,top:549,width:350,height:140},350);
 const fullscreenOverlay=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800">${text(350,185,38,['Fullscreen controls,','room chat and messages.'])}${text(350,294,20,['Participants at the top. Chat at the bottom.','The center stays available for video.'],'#d6d9df')}<rect x="1170" y="760" width="110" height="40" fill="#141a23"/><text x="1270" y="788" text-anchor="end" fill="#b7bdc9" font-family="Arial,sans-serif" font-size="11">Example room</text></svg>`);
 await sharp(path.join(source,'capture-fullscreen.png')).resize(1280,800).composite([{input:fullscreenOverlay}]).removeAlpha().png().toFile(path.join(out,'02-fullscreen.png'));
 const arabic=await crop('capture-arabic.png',{left:1060,top:24,width:356,height:546},356);
 await save('03-languages.png',[{input:arabic,left:848,top:152}],mark(64,55,1.5)+text(111,85,26,['SyncWatch'])+text(64,255,44,['19 interface languages.','A visible language selector.'])+text(64,415,22,['English starts by default.','Your choice is saved across sessions.'],'#b7bdc9')+text(64,565,20,['English · Español · Português · Deutsch · Français','日本語 · 한국어 · العربية · हिन्दी · 中文'],'#b7bdc9'));
 for(const [file,w,h] of [['promo-small.png',440,280],['promo-marquee.png',1400,560]]){
  const scale=w===440?5.5:10, x=w===440?151:180,y=w===440?60:160;
  await sharp(base(w,h,mark(x,y,scale)+(w===440?text(220,235,28,['SyncWatch'],'#fff',600).replace('x="220"','text-anchor="middle" x="220"'):text(535,285,70,['SyncWatch'],'#fff',600)))).removeAlpha().png().toFile(path.join(out,file));
 }
 const icon=await sharp(path.resolve('extension/icons/mark.svg')).resize(96,96).png().toBuffer();
 await sharp({create:{width:128,height:128,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:icon,left:16,top:16}]).png().toFile(path.join(out,'icon128.png'));
 for(const file of fs.readdirSync(out).filter(f=>f.endsWith('.png'))){const m=await sharp(path.join(out,file)).metadata();console.log(file,m.width+'x'+m.height,'channels='+m.channels);}
})();
