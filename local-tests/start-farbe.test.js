/* Browsertest: Start ohne gelbes Aufblitzen – in „Spielen“ ist die Farbe schon beim ersten Zeichnen türkis
   und der Übungs-Bildschirm wird nicht kurz gezeigt. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  // Skripte künstlich verzögern: so sieht man, was vor main.js gezeichnet wird
  setTimeout(()=>{ try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()} }, p.endsWith('.js')?150:0)});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8154,'127.0.0.1',r));
  const br=await chromium.launch();
  for(const mode of ['play','train']){
    const ctx=await br.newContext({viewport:{width:375,height:667}});
    await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
    const pg=await ctx.newPage(); const errs=[];
    pg.on('pageerror',e=>errs.push(e.message));
    await pg.addInitScript(m=>{try{localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true,mode:m}))}catch(e){}
      document.addEventListener('DOMContentLoaded',()=>{ const a=getComputedStyle(document.body).getPropertyValue('--acc').trim();
        window.__first={acc:a, home:!document.querySelector('#home').classList.contains('hidden')} });},mode);
    await pg.goto('http://127.0.0.1:8154/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
    const f=await pg.evaluate(()=>window.__first);
    if(mode==='play'){
      ok(f.acc==='#1fb8a6','Spielen: Akzentfarbe beim ersten Zeichnen schon türkis ('+f.acc+')');
      ok(!f.home,'Spielen: Übungs-Bildschirm nicht sichtbar vor dem Start');
      ok(await pg.evaluate(()=>curScreen()==='play'),'Danach: Spiel-Bildschirm');
    } else {
      ok(f.acc==='#ffb020','Üben: gelb wie gehabt');
      ok(await pg.evaluate(()=>curScreen()==='home'),'Üben: Trainings-Bildschirm erscheint');
    }
    ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
    await ctx.close();
  }
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
