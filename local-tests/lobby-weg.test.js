/* Browsertest (v3.40): Lobby kurz verlassen, nur eine Lobby, Tisch in den Einstellungen, nach dem Spiel immer zurück zur Lobby,
   Speicher-Hinweis blitzt nicht bei jedem Tor. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const H='11111111-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8146,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(([u])=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u);
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, [H]);
  await pg.goto('http://127.0.0.1:8146/',{waitUntil:'networkidle'}); await pg.waitForTimeout(900);
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const shown=sel=>pg.evaluate(s=>{const e=document.querySelector(s);return !!e&&!e.classList.contains('hidden')&&e.offsetParent!==null},sel);
  await pg.waitForSelector('#pNick'); await pg.click('#pNick'); await pg.fill('.dlg .dinput','Olli'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(500);
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(100);
  await pg.fill('#pcGps input','3'); await pg.click('#pcStw button:has-text("Nur ein Satz")');
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Lobby offen');

  console.log('== Lobby kurz verlassen ==');
  ok(await vis('tabbar'),'Reiterleiste in der Lobby sichtbar');
  await pg.click('#tabbar [data-tab="rank"]'); await pg.waitForTimeout(600);
  ok(await vis('rank'),'Bilanz geöffnet');
  ok(await shown('#lobBar'),'Oben: „Zurück zur Lobby“');
  await pg.click('#lobBar'); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Zurück in der Lobby');
  ok(!(await shown('#lobBar')),'In der Lobby selbst kein Streifen');

  console.log('== Nur eine Lobby ==');
  await pg.click('#tabbar [data-tab="play"]'); await pg.waitForTimeout(1000);
  ok(await shown('#pResume'),'Spiel-Reiter: „Zur Lobby“');
  ok(!(await shown('#pLobby'))&&!(await shown('#pJoinBtn')),'Kein „Lobby öffnen“ / „Beitreten“, solange ich in einer Lobby bin');
  await pg.click('#pResume'); await pg.waitForTimeout(800);

  console.log('== Tisch in den Einstellungen ==');
  await pg.click('#lobSet'); await pg.waitForTimeout(300); await pg.click('.dlg [data-s="rules"]'); await pg.waitForTimeout(300);
  ok(await pg.$('.dlg select.tblsel')!==null,'Tisch-Auswahl unten im Einstellungs-Dialog');
  await pg.selectOption('.dlg select.tblsel','bonzini'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(800);
  ok(await pg.evaluate(()=>__fake.DB.matches.slice(-1)[0].tbl)==='bonzini','Tisch gewechselt (Bonzini)');
  ok((await (async()=>{await pg.click('#lobSet');const t=await pg.textContent('.dlg');await pg.click('.dlg .dbtns [data-i]:last-child');return t})()).includes('Bonzini'),'Einstellungen zeigen das neue Tischmodell');

  console.log('== Spiel, Speicher-Hinweis, danach zurück zur Lobby ==');
  await pg.click('#lobBody .lpt2 .lpseat.free >> nth=0'); await pg.waitForTimeout(300); await pg.click('.dlg .dbtns button:has-text("Gast einsetzen")'); await pg.waitForTimeout(300);
  if(await pg.$('.dlg .picklist')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) }
  await pg.fill('.dlg .dinput','Mia'); await pg.click('.dlg .dbtns [data-i="0"]');
  await pg.waitForTimeout(600);
  await pg.click('#lobStart'); await pg.waitForTimeout(1000);
  ok(await vis('match'),'Spiel läuft');
  await pg.click('#mArea .ptile[data-team="1"]');
  const flash=await pg.evaluate(()=>new Promise(r=>{let seen=false;const t0=Date.now();const f=()=>{if(!document.querySelector('#mSync').classList.contains('hidden'))seen=true;if(Date.now()-t0<800)requestAnimationFrame(f);else r(seen)};f()}));
  ok(!flash,'Kein „noch nicht gespeichert“ beim normalen Tor');
  await pg.waitForTimeout(400);
  await pg.click('#mArea .ptile[data-team="1"]'); await pg.waitForTimeout(400);
  await pg.click('#mArea .ptile[data-team="1"]'); await pg.waitForTimeout(1200);
  ok(await shown('#msumNext')&&!(await pg.$('#msumDone')),'Nach dem Spiel nur „Zurück zur Lobby“');
  await pg.click('#msumNext'); await pg.waitForTimeout(1000);
  ok(await vis('lobby'),'Zurück in der Lobby');

  console.log('== Lobby schließen: Streifen weg ==');
  await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); await pg.click('#lobClose'); await pg.waitForTimeout(300); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  await pg.click('#tabbar [data-tab="rank"]'); await pg.waitForTimeout(400);
  ok(!(await shown('#lobBar')),'Nach dem Schließen kein „Zurück zur Lobby“');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
