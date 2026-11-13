const fs=require('fs'),path=require('path'),sharp=require('../../server/node_modules/sharp');
const root=path.resolve(__dirname,'..');const locales=Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname,'copy.json'),'utf8')));
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
async function label(str,w,h,size){return sharp({text:{text:`<span foreground="#f4f5f6">${esc(str)}</span>`,font:`Arial ${size}`,width:w,height:h,rgba:true,align:'left',spacing:8,wrap:'word-char'}}).png().toBuffer();}
(async()=>{const thumbs=[];for(const code of locales){const dest=path.join(root,'locales',code,'screenshots');fs.mkdirSync(dest,{recursive:true});const lead=fs.readFileSync(path.join(root,'locales',code,'description.txt'),'utf8').split('\n\n')[0];
const panel=await sharp(path.join(__dirname,'captures',code+'-window.jpg')).extract({left:2264,top:334,width:712,height:1360}).resize(356,680).png().toBuffer();
const title=await label(lead,660,300,44);const brand=Buffer.from('<svg width="1280" height="800"><text x="64" y="90" font-family="Arial" font-weight="600" font-size="30" fill="#fff">SyncWatch</text><text x="64" y="735" font-family="Arial" font-size="18" fill="#aeb7c6">0.12.0</text></svg>');
await sharp({create:{width:1280,height:800,channels:3,background:'#080b10'}}).composite([{input:brand},{input:title,left:64,top:240},{input:panel,left:860,top:60}]).removeAlpha().png().toFile(path.join(dest,'01-room.png'));
const smallTitle=await label(lead,540,230,32);const overlay=Buffer.from('<svg width="1280" height="800"><text x="340" y="125" font-family="Arial" font-weight="600" font-size="28" fill="#fff">SyncWatch</text></svg>');
await sharp(path.join(__dirname,'captures',code+'-fullscreen.jpg')).resize(1280,800).composite([{input:overlay},{input:smallTitle,left:340,top:175}]).removeAlpha().png().toFile(path.join(dest,'02-fullscreen.png'));
for(const file of ['01-room.png','02-fullscreen.png']){const p=path.join(dest,file);const m=await sharp(p).metadata();if(m.width!==1280||m.height!==800||m.channels!==3)throw Error('Invalid image '+p);thumbs.push({input:await sharp(p).resize(320,200).png().toBuffer(),left:((thumbs.length)%4)*320,top:Math.floor(thumbs.length/4)*224});}
console.log(code,'2 images 1280x800 RGB');}
await sharp({create:{width:1280,height:Math.ceil(thumbs.length/4)*224,channels:3,background:'#444'}}).composite(thumbs).png().toFile(path.join(__dirname,'localized-contact-sheet.png'));
})();
