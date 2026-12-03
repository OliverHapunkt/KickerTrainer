/* Browsertest: App teilen (v3.29) – Karte unter Mehr › Hilfe, QR-Bild, Teilen-Knopf. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8135,'127.0.0.1',r));
  const br=await chromium.launch(); const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true})); window.__shared=null;
    navigator.share=async d=>{window.__shared=d} });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push(e.message)); pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
  await pg.goto('http://127.0.0.1:8135/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(()=>{document.querySelectorAll('.overlay').forEach(e=>e.remove());go('settings');setView('hilfe')}); await pg.waitForTimeout(400);
  ok(await pg.isVisible('#appQr svg'),'QR-Code sichtbar unter Hilfe');
  const box=await pg.$eval('#appQr',e=>e.getBoundingClientRect().width);
  ok(box>=150&&box<=260,'Größe passt auf dem Handy ('+Math.round(box)+' px)');
  ok(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'kein waagerechtes Scrollen');
  await (await pg.$('#appQr')).screenshot({path:'/tmp/qr.png'});
  await pg.click('#btnShareApp'); await pg.waitForTimeout(200);
  const sh=await pg.evaluate(()=>window.__shared);
  ok(sh&&sh.url==='https://oliverhapunkt.github.io/KickerTrainer/','Teilen-Menü bekommt die App-Adresse');
  await pg.evaluate(()=>{navigator.share=undefined;navigator.clipboard.writeText=async t=>{window.__clip=t}}); 
  await pg.click('#btnShareApp'); await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>window.__clip)==='https://oliverhapunkt.github.io/KickerTrainer/','Ohne Teilen-Menü: Link kopiert');
  // Symbol oben rechts auf allen Tab-Seiten, nicht beim Zählen
  for(const id of ['home','chal','stats','settings','play','groups','rank']){
    await pg.evaluate(i=>go(i),id); await pg.waitForTimeout(150);
    const r=await pg.evaluate(i=>{const b=document.querySelector('#'+i+' .sharebtn:not(.helpbtn)'); if(!b) return null; const x=b.getBoundingClientRect(); return {r:x.right,w:x.width,vis:x.width>0}},id);
    ok(r&&r.vis&&r.r>=330&&r.r<=375,'Teilen-Symbol rechts oben auf '+id);
  }
  ok(await pg.evaluate(()=>!document.querySelector('#match .sharebtn, #mine .sharebtn, #lobby .sharebtn')),'kein Symbol auf Zähl- und Lobby-Seiten');
  await pg.evaluate(()=>go('rank')); await pg.click('#rank .sharebtn:not(.helpbtn)'); await pg.waitForTimeout(250);
  ok(await pg.isVisible('.dlg .qrbox svg'),'Antippen zeigt den QR-Code');
  await pg.screenshot({path:'/tmp/dlg.png'});
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(250);
  ok((await pg.evaluate(()=>window.__shared)||{}).url==='https://oliverhapunkt.github.io/KickerTrainer/','Link teilen im Dialog');
  ok(errs.length===0,'Keine Browser-Fehler'+(errs.length?': '+errs[0]:''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
