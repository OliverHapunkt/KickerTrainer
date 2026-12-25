/* Browsertest: Hinweise verschwinden erst mit „Nicht mehr anzeigen“; „?“-Hilfe je Reiter. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8144,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  const title=()=>pg.$eval('.dlg .dtitle',x=>x.textContent).catch(()=>null);
  const btn=t=>pg.click('.dlg .dbtns button:has-text("'+t+'")');
  // Neuer Start in einem frischen Tab (sessionStorage leer)
  const fresh=async()=>{ await pg.evaluate(()=>sessionStorage.clear()); await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1000) };
  await pg.goto('http://127.0.0.1:8144/',{waitUntil:'networkidle'}); await pg.waitForTimeout(1000);

  console.log('== Installations-Hinweis ==');
  ok((await title())==='App auf den Home-Bildschirm','Hinweis erscheint');
  ok(!!(await pg.$('.dlg .nomorecb')),'Haken „Nicht mehr anzeigen“ da');
  await btn('Verstanden'); await pg.waitForTimeout(700);
  ok((await title())==='Willkommen bei der KickerApp','Danach die Auswahl: Spiele zählen oder Trainieren');
  await pg.click('.dlg [data-fc="train"]'); await pg.waitForTimeout(700);
  ok((await title())==='Erst spielen, dann eintippen','Danach die Einführung (Training)');
  await btn('Überspringen'); await pg.waitForTimeout(300);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1000);
  ok(!(await title()),'Im selben Start kein zweites Mal');
  await fresh();
  ok((await title())==='App auf den Home-Bildschirm','Ohne Haken: beim nächsten Start wieder da');
  await pg.check('.dlg .nomorecb'); await btn('Verstanden'); await pg.waitForTimeout(700);
  ok((await title())==='Erst spielen, dann eintippen','Einführung kommt ohne Haken auch wieder');
  await pg.check('.dlg .nomorecb'); await btn('Überspringen'); await pg.waitForTimeout(300);
  await fresh();
  ok(!(await title()),'Mit Haken: beide weg');

  console.log('== „?“-Hilfe ==');
  ok((await pg.$$('#home .ptitle .helpbtn')).length===1,'„?“ auf Training');
  await pg.click('#home .ptitle .helpbtn'); await pg.waitForTimeout(300);
  ok((await title())==='Training','Hilfe Training');
  ok(!(await pg.$('.dlg .nomorecb')),'Hilfe hat keinen Haken');
  await pg.click('.dlg [data-hh="pwa"]'); await pg.waitForTimeout(400);
  ok((await title())==='App auf den Home-Bildschirm'&&!(await pg.$('.dlg .nomorecb')),'Installations-Hinweis aus der Hilfe wieder abrufbar');
  await btn('Verstanden'); await pg.waitForTimeout(200);
  await pg.evaluate(()=>{ S.mode='play'; go('rank') }); await pg.waitForTimeout(300);
  await pg.click('#rank .ptitle .helpbtn'); await pg.waitForTimeout(300);
  ok((await title())==='Bilanz','Hilfe Bilanz');
  await btn('Schließen');
  await pg.screenshot({path:'/tmp/help_head.png',clip:{x:0,y:0,width:375,height:90}});
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
