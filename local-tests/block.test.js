/* Browsertest: fertige Übungen und 10-Bälle-Training (v3.87).
   Geprüft: neue Nutzer sehen drei Übungen statt Einstellungen; ein Block = eine Eingabe; Quote je Ziel stimmt; Zurück ersetzt den
   letzten Block; eindeutige Zeiten; keine erfundene „beste Serie“; Beenden mitten im Block; Wechsel zu Profi und zurück. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  try{const b=fs.readFileSync(path.join(ROOT,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0;const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m);if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8206,'127.0.0.1',r));const br=await chromium.launch(),errs=[];
  const ctx=await br.newContext({viewport:{width:390,height:844}}),pg=await ctx.newPage();
  pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
  await pg.goto('http://127.0.0.1:8206/',{waitUntil:'networkidle'});await pg.waitForTimeout(600);
  ok(await pg.evaluate(()=>S.lvl)==='simple','Frische Installation: fertige Übungen');
  await pg.evaluate(()=>{S.onb=true;S.pwa=true;saveS();document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  ok(await pg.isVisible('.bkmain')&&(await pg.$$('.bkrow')).length===2,'Drei Übungen sichtbar');
  ok(await pg.isHidden('#proCard')&&await pg.isHidden('#gamHome')&&await pg.isHidden('#lpHome'),'Keine Einstellungen, kein Lernpfad');
  ok(await pg.evaluate(()=>document.querySelector('#lvlPro').getBoundingClientRect().bottom<document.querySelector('#tabbar').getBoundingClientRect().top),'Alles ohne Scrollen');
  await pg.click('[data-bseg="5"]');await pg.click('[data-bk="one"]');
  ok(/Ziel 5/.test(await pg.textContent('.bktgt')),'Startet mit dem gewählten Ziel');
  await pg.click('[data-b="ask"]');ok((await pg.$$('.bkpad button')).length===11,'Eingabe 0 bis 10');
  await pg.click('[data-b="back"]');ok(await pg.isVisible('.bktgt'),'„Noch nicht fertig“ führt zurück');
  await pg.click('[data-b="ask"]');await pg.click('[data-hits="7"]');await pg.waitForTimeout(200);
  let q=await pg.evaluate(()=>({n:D.shots.length,h:D.shots.filter(s=>s.h).length,g:[...new Set(D.shots.map(s=>s.g))],u:new Set(D.shots.map(s=>s.t)).size,run:bestRun(D.shots),blk:D.shots.every(s=>s.blk===1)}));
  ok(q.n===10&&q.h===7&&q.g.join()==='5'&&q.u===10,'Eine Eingabe = 10 Einträge, 7 Treffer auf Ziel 5, eindeutige Zeiten');
  ok(q.blk&&q.run===0,'Als Block markiert, keine erfundene Serie');
  ok(/70 %/.test(await pg.textContent('#summaryBody')),'Auswertung 70 %');
  await pg.click('#sumAgain');ok(await pg.isVisible('.bktgt'),'„Nochmal“ startet denselben Block');
  await pg.click('[data-b="end"]');await pg.waitForTimeout(200);
  ok(await pg.isVisible('#home')&&await pg.evaluate(()=>D.sessions.length)===1,'Beenden ohne Eingabe: keine leere Session');
  ok(/zuletzt 7 von 10/.test(await pg.textContent('.bklast')),'Letztes Ergebnis steht an der Übung');
  await pg.click('[data-bk="all"]');
  for(const h of [5,4,3]){await pg.click('[data-b="ask"]');await pg.click('[data-hits="'+h+'"]')}
  await pg.click('[data-b="undo"]');await pg.click('[data-hits="1"]');
  for(const h of [2,0]){await pg.click('[data-b="ask"]');await pg.click('[data-hits="'+h+'"]')}
  q=await pg.evaluate(()=>{const id=D.sessions[1].id,a=D.shots.filter(s=>s.s===id);return{n:a.length,u:new Set(a.map(s=>s.t)).size,by:[1,2,3,4,5].map(g=>a.filter(s=>s.g===g&&s.h).length).join()}});
  ok(q.n===25&&q.u===25&&q.by==='5,4,1,2,0','Alle 5 Ziele, „Zurück“ ersetzt den Block: '+q.by);
  await pg.click('#sumStats');await pg.waitForTimeout(300);
  ok(!/Verlauf in der Session/.test(await pg.textContent('#statsBody')),'Statistik zeigt keinen erfundenen Verlauf');
  await pg.evaluate(()=>go('home'));await pg.click('[data-bk="pass"]');
  ok(/Wall/.test(await pg.textContent('.bktgt')),'Pässe: Wall zuerst');
  await pg.click('[data-b="ask"]');await pg.click('[data-hits="6"]');await pg.click('[data-b="ask"]');await pg.click('[data-b="end"]');await pg.waitForTimeout(200);
  ok(/zählt dann nicht/.test(await pg.textContent('.dlg')),'Rückfrage beim Beenden mitten im Block');
  await pg.click('.dlg .primary');await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>D.shots.filter(s=>s.g==='wall').length)===10&&await pg.evaluate(()=>D.shots.filter(s=>s.g==='lane').length)===0,'Eingetragener Block bleibt, offener zählt nicht');
  await pg.click('#sumHome');await pg.click('#lvlPro');
  ok(await pg.isVisible('#proCard')&&await pg.isHidden('#easyHome'),'Profi: alle Einstellungen');
  await pg.click('#lvlEasy');ok(await pg.isVisible('.bkmain'),'… und zurück');
  ok(!errs.length,'Keine Fehler '+errs.join('|'));
  await br.close();srv.close();console.log(fails?fails+' FEHLER':'ALLES GRÜN');process.exit(fails?1:0);
})();
