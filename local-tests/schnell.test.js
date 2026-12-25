/* Browsertest: Schnell zählen (v3.87). Ohne Konto: Spiel bleibt auf dem Gerät, wird nie still hochgeladen, Übernahme nur auf Knopfdruck.
   Mit Konto: Namen werden zu Gästen (kein doppelter Gast), Tore und Torschützen kommen richtig an, „Nochmal“ startet sofort. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'),HERE=__dirname;const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const U='11111111-0000-4000-8000-000000000001';
let fails=0;const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m);if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8207,'127.0.0.1',r));const br=await chromium.launch(),errs=[];
  const ctx=await br.newContext({viewport:{width:390,height:844}});await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{localStorage.setItem('__newstart','1');if(!localStorage.getItem('kt2_settings'))localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true,mode:'play'}))});
  const pg=await ctx.newPage();pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
  const load=async()=>{await pg.goto('http://127.0.0.1:8207/',{waitUntil:'networkidle'});await pg.waitForTimeout(900)};
  const goal=async(t,n,i=0)=>{for(let k=0;k<n;k++){await pg.locator('#mArea [data-team="'+t+'"][data-pid]').nth(i).dispatchEvent('pointerdown');await pg.waitForTimeout(50)}};
  await load();
  ok(await pg.isVisible('#pQuick')&&await pg.isVisible('#pAcNew'),'Ohne Konto: „Spiel zählen“ sofort da, Konto als Angebot');
  await pg.click('#pQuick');await pg.fill('[data-qn="0"]','Olli');await pg.fill('[data-qn="2"]','olli');await pg.click('.dlg .primary');await pg.waitForTimeout(200);
  ok(/denselben Namen/.test(await pg.$$eval('.toast',t=>t.map(x=>x.textContent).join()))&&await pg.isVisible('.dlg'),'Gleicher Name: Hinweis, Fenster bleibt offen');
  await pg.fill('[data-qn="2"]','Basti');await pg.click('.dlg .primary');await pg.waitForTimeout(200);
  ok(await pg.isVisible('#match'),'Los: direkt im Zählen');
  await goal(1,3);await goal(2,1);
  await load();ok(/läuft/.test(await pg.textContent('#pOff')),'Neu geladen: laufendes Spiel ist noch da');
  await pg.click('#pOff [data-oid]');await goal(1,2);await pg.waitForTimeout(300);
  ok(/5 : 1/.test(await pg.textContent('#msumBody'))&&await pg.isVisible('#qkAcc'),'Ergebnis 5 : 1, danach das Angebot fürs Konto');
  ok(await pg.evaluate(()=>{const r=document.querySelector('#msumDone').getBoundingClientRect();return r.bottom<=innerHeight}),'Alle Knöpfe ohne Scrollen');
  await pg.click('#msumDone');await pg.waitForTimeout(300);
  // Anmelden mit einem Konto: nichts passiert von selbst
  await pg.evaluate(u=>{localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token',JSON.stringify({user:{id:u}}));localStorage.setItem('__fakeuid',u)},U);
  await load();await pg.click('#pNick');await pg.fill('.dlg .dinput','Oliver');await pg.click('.dlg .dbtns [data-i="0"]');await pg.waitForTimeout(1200);
  await pg.evaluate(()=>offUpload());await pg.waitForTimeout(300);
  ok(await pg.evaluate(()=>__fake.DB.matches.length)===0&&await pg.isVisible('#qkTake'),'Angemeldet: kein stilles Hochladen, Knopf „übernehmen“');
  await pg.click('#qkTake');await pg.waitForTimeout(900);
  let r=await pg.evaluate(()=>{const D=__fake.DB,m=D.matches[0],b=D.players.find(p=>p.nickname==='Basti'),me=D.players.find(p=>p.nickname==='Oliver');
    return{n:D.matches.length,st:m&&m.state,cat:m&&m.category,off:OFF.length,b:b&&b.kind,g1:D.goals.filter(g=>g.scorer_id===me.id).length,g2:D.goals.filter(g=>g.scorer_id===b.id).length}});
  ok(r.n===1&&r.st==='confirmed'&&r.cat==='casual'&&r.off===0,'Übernommen: ein Spiel, fertig, locker');
  ok(r.b==='guest'&&r.g1===5&&r.g2===1,'Basti ist Gast, Tore bei den richtigen Leuten (5 / 1)');
  // Mit Konto, Doppel, vorhandener Gast
  await pg.click('#pQuick');await pg.click('.dlg .chip:has-text("2 gegen 2")');
  await pg.fill('[data-qn="1"]','Cara');await pg.fill('[data-qn="2"]','basti');await pg.fill('[data-qn="3"]','');await pg.click('.dlg .primary');await pg.waitForTimeout(200);
  await goal(1,2,1);await goal(1,3,0);await pg.waitForTimeout(1200);
  r=await pg.evaluate(()=>{const D=__fake.DB,c=D.players.find(p=>p.nickname==='Cara');return{n:D.matches.length,b:D.players.filter(p=>p.nickname.toLowerCase()==='basti').length,c:D.goals.filter(g=>g.scorer_id===c.id&&g.scorer_position==='def').length,off:OFF.length}});
  ok(r.n===2&&r.off===0&&r.b===1,'Doppel gespeichert, Gast „Basti“ nicht doppelt angelegt');
  ok(r.c===2,'Cara: 2 Tore aus der Abwehr');
  await pg.click('#qkAgain');await pg.waitForTimeout(200);
  ok(await pg.isVisible('#match')&&/0\s*:\s*0/.test(await pg.textContent('#mScore'))&&await pg.isHidden('#msummary'),'„Nochmal“: gleiche Spieler, 0 : 0');
  ok(!errs.length,'Keine Fehler '+errs.join('|'));
  await br.close();srv.close();console.log(fails?fails+' FEHLER':'ALLES GRÜN');process.exit(fails?1:0);
})();
