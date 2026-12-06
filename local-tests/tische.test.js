/* Browsertest: Tische mit QR (v3.50) – in der Gruppe anlegen, QR-Dialog, Scan per Link ?t=, Status in der Gruppe. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}
});
const ME='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002', G='99990000-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8155,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(u=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    if(!localStorage.getItem('__fakeuid')) localStorage.setItem('__fakeuid', u); localStorage.setItem('__newstart','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, ME);
  await pg.goto('http://127.0.0.1:8155/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([a,b,g])=>{const D=__fake.DB;
    D.players.push({id:a,user_id:a,nickname:'Oli',kind:'account'},{id:b,user_id:b,nickname:'Basti',kind:'account'});
    D.groups.push({id:g,name:'Büro',invite_code:'ABCD2345'});
    D.group_members.push({group_id:g,player_id:a,role:'owner'},{group_id:g,player_id:b,role:'member'}); __fake.persist()},[ME,B,G]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(800);
  ok(await pg.isVisible('#tqNewOwn'),'Übersicht: Link „Tisch ohne Gruppe anlegen“');
  await pg.click('[data-gid]'); await pg.waitForTimeout(800);
  ok(/Noch kein Tisch/.test(await pg.textContent('#groupsBody')),'Gruppe: Karte „Tische“ leer');
  await pg.click('#tqNew'); await pg.waitForTimeout(200);
  await pg.fill('.dlg .dinput','Keller'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(250);
  await pg.click('.dlg .pickrow[data-t="bonzini"]'); await pg.waitForTimeout(600);
  const tc=await pg.evaluate(()=>__fake.tableCreate);
  ok(tc && tc.p_name==='Keller' && tc.p_group==='99990000-0000-4000-8000-000000000001' && tc.p_model==='bonzini','table_create mit Name, Gruppe, Modell');
  ok(await pg.isVisible('.dlg .qrbig svg'),'Nach dem Anlegen: QR-Dialog');
  // Bierdeckel als PDF
  await pg.click('.dlg .dbtns button:has-text("QR-Code drucken")'); await pg.waitForTimeout(300);
  const dlP=pg.waitForEvent('download'); await pg.click('.dlg .dbtns button:has-text("Bierdeckel")'); const dl=await dlP;
  ok(/^KickerApp-Tisch-Keller\.pdf$/.test(dl.suggestedFilename()),'Bierdeckel-PDF wird geladen: '+dl.suggestedFilename());
  const pdf=await pg.evaluate(()=>window.__lastCoaster||'');
  ok(pdf.startsWith('%PDF-1.4') && /MediaBox \[0 0 303\.31 303\.31\]/.test(pdf) && /Keller/.test(pdf),'PDF: 107 mm rund, mit Tischname');
  ok(/Neu hier\?/.test(pdf) && /Home-Bildschirm/.test(pdf) && /Mit der KickerApp scannen/.test(pdf) && !/Tisch: /.test(pdf),'PDF: zwei getrennte Wege; kurzer Name steht im Code, nicht als Überschrift');
  const lang=await pg.evaluate(()=>{const q=qrcode(0,'H');q.addData('https://x/?t=ABCD2345');q.make();return tpPdf({name:'Vereinsheim Obergeschoss Tisch Nummer 12 A',code:'x'},'',q)});
  ok(/Tisch: Vereinsheim/.test(lang),'PDF: langer Name wird Überschrift, nicht ins Namensfeld gepresst');
  await pg.click('.tqrow'); await pg.waitForTimeout(500);
  ok(/QR-Code drucken/.test(await pg.textContent('.dlg')) && /Code erneuern/.test(await pg.textContent('.dlg')),'Verwalten-Knöpfe für den Ersteller');
  await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(300);
  ok(/Keller/.test(await pg.textContent('#groupsBody')) && /frei/.test(await pg.textContent('.tqrow')),'Tisch in der Liste, frei');
  // Hausregeln setzen: Doppel
  await pg.click('.tqrow'); await pg.waitForTimeout(500);
  await pg.click('.dlg .dbtns button:has-text("Hausregeln")'); await pg.waitForTimeout(400);
  await pg.click('.dlg [data-f="mode"] button:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(600);
  ok(await pg.evaluate(()=>__fake.house && __fake.house.mode==='double'),'Hausregeln gespeichert (Doppel)');
  const code=await pg.evaluate(()=>__fake.DB.kicker_tables[0].code);
  // Druckseite
  const pp=await ctx.newPage(); await pp.goto('http://127.0.0.1:8155/tisch.html?c='+code+'&n=Keller&m=Bonzini%20B90'); await pp.waitForTimeout(300);
  ok(await pp.isVisible('#q svg') && (await pp.textContent('#n'))==='Keller','Druckseite zeigt Name und QR');
  await pp.close();
  // Basti scannt den Tisch (Link ?t=) → legt die Lobby an
  await pg.evaluate(b=>localStorage.setItem('__fakeuid', b), B);
  await pg.goto('http://127.0.0.1:8155/?t='+code,{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  const lob=await pg.evaluate(()=>__fake.DB.lobbies.find(l=>l.table_id && l.state==='open'));
  ok(lob && lob.host_id===B,'Scan per Link: Lobby am Tisch, Scanner ist Host');
  ok(await pg.evaluate(id=>(__fake.DB.matches.find(m=>m.lobby_id===id)||{}).mode, lob && lob.id)==='double','… mit den Hausregeln (Doppel)');
  ok(!/[?&]t=/.test(await pg.evaluate(()=>location.search)),'Adresse aufgeräumt');
  ok(/Tisch Keller|Am Tisch/.test(await pg.textContent('body')),'Lobby nennt den Tisch');
  // v3.57: Kopfzeile der Lobby – Wertung, Tisch antippen → Tischbuch
  ok(await pg.isVisible('.ctxbar .cx.rk, .ctxbar .cx.ca'),'Lobby-Kopfzeile zeigt Gewertet/Locker');
  ok(/Tisch Keller/.test(await pg.textContent('#lobBook')),'… und den Tisch als Knopf');
  await pg.click('#lobBook'); await pg.waitForTimeout(500);
  ok(/Tischbuch · Keller/.test(await pg.textContent('.dlg')) && /gespielt haben/.test(await pg.textContent('.dlg')),'Tisch antippen öffnet das Tischbuch mit Sichtbarkeitshinweis');
  await pg.screenshot({path:'/tmp/qrt/z1_lobbybuch.png'});
  await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(200);
  await pg.screenshot({path:'/tmp/qrt/z0_lobby.png'});
  // Oli scannt im Beitritts-Dialog nicht (Kamera) – direkt pTableEnter → tritt bei
  await pg.evaluate(a=>localStorage.setItem('__fakeuid', a), ME);
  await pg.goto('http://127.0.0.1:8155/?t='+code.toLowerCase(),{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  const n=await pg.evaluate(id=>__fake.DB.lobby_members.filter(x=>x.lobby_id===id && !x.left_at).length, lob.id);
  ok(n===2,'Zweiter Scan (klein geschrieben): tritt derselben Lobby bei');
  ok(await pg.evaluate(()=>__fake.DB.lobbies.filter(l=>l.table_id && l.state==='open').length)===1,'Weiterhin genau eine Lobby am Tisch');
  // Status in der Gruppe
  await pg.evaluate(()=>{ L=null; go('groups') }); await pg.waitForTimeout(500);
  await pg.evaluate(()=>{ GR.open=null; TQ.rows={}; renderGroups() }); await pg.waitForTimeout(500);
  await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  ok(/Lobby offen/.test(await pg.textContent('.tqrow')) && /Basti/.test(await pg.textContent('.tqrow')),'Gruppe sieht „Lobby offen“ mit Spielern');
  // Tischbuch: ein beendetes Spiel am Tisch
  await pg.evaluate(()=>{ const D=__fake.DB, lob=D.lobbies.find(l=>l.table_id);
    D.matches.push({id:'mb1',host_id:D.players[0].id,mode:'single',detail:'simple',goals_per_set:5,sets_to_win:1,state:'confirmed',lobby_id:lob.id,finished_at:new Date().toISOString(),created_at:new Date().toISOString(),category:'ranked'});
    D.match_players.push({match_id:'mb1',player_id:D.players[0].id,team:1},{match_id:'mb1',player_id:D.players[1].id,team:2});
    D.match_sets.push({match_id:'mb1',set_no:1,score1:5,score2:2,winner_team:1}); __fake.persist(); TQ.rows={}; renderGroups() }); await pg.waitForTimeout(900);
  await pg.click('.tqrow'); await pg.waitForTimeout(600);
  await pg.click('.dlg .dbtns button:has-text("Tischbuch")'); await pg.waitForTimeout(500);
  const bk=await pg.textContent('.dlg');
  ok(/Tischbuch · Keller/.test(bk) && /1 Spiel/.test(bk) && /Meiste Siege/.test(bk) && /Letzte Spiele/.test(bk),'Tischbuch zeigt Spiel, Siege, letzte Spiele');
  await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(200);
  // Zuschauen: laufendes Spiel am Tisch mit einem Tor
  await pg.evaluate(()=>{ const D=__fake.DB, lob=D.lobbies.find(l=>l.table_id&&l.state==='open');
    D.matches.push({id:'mw1',host_id:D.players[1].id,mode:'single',detail:'full',goals_per_set:5,sets_to_win:1,state:'running',lobby_id:lob.id,started_at:new Date(Date.now()-90e3).toISOString(),played_ms:90000,run_since:new Date().toISOString(),category:'ranked'});
    D.match_players.push({match_id:'mw1',player_id:D.players[1].id,team:1},{match_id:'mw1',player_id:D.players[0].id,team:2});
    D.match_sets.push({match_id:'mw1',set_no:1,score1:1,score2:0,winner_team:null});
    D.goals.push({match_id:'mw1',set_no:1,seq:1,team:1,scorer_id:D.players[1].id,scorer_position:null,own_goal:false,t:new Date(Date.now()-30e3).toISOString()});
    __fake.persist(); TQ.rows={}; renderGroups() }); await pg.waitForTimeout(900);
  await pg.click('.tqrow'); await pg.waitForTimeout(600);
  ok(/Zuschauen/.test(await pg.textContent('.dlg .dbtns')),'Bei laufendem Spiel: Knopf „Zuschauen“');
  ok(await pg.evaluate(()=>getComputedStyle(document.body).position==='fixed'),'Offenes Fenster sperrt den Hintergrund');
  await pg.click('.dlg .dbtns button:has-text("Zuschauen")'); await pg.waitForTimeout(900);
  const tw=await pg.textContent('.twview');
  ok(/live/.test(tw) && /1 : 0/.test(tw) && /Basti/.test(tw) && /Oli/.test(tw),'Zuschauer sieht Teams und Stand live');
  ok(/Torverlauf/.test(tw) && /1:0/.test(tw),'… und den Torverlauf');
  await pg.evaluate(()=>{ const D=__fake.DB, m=D.matches.find(x=>x.id==='mw1'); D.match_sets.find(x=>x.match_id==='mw1').score2=1;
    D.goals.push({match_id:'mw1',set_no:1,seq:2,team:2,scorer_id:D.players[0].id,own_goal:false,t:new Date().toISOString()}); __fake.persist() });
  await pg.waitForTimeout(4600);
  ok(/1 : 1/.test(await pg.textContent('.twview')),'Nach 4 s neuer Stand ohne Zutun');
  await pg.screenshot({path:'/tmp/watch.png'});
  await pg.click('#twBack'); await pg.waitForTimeout(200);
  ok(!(await pg.$('.twview')),'Zurück schließt die Ansicht');
  ok(await pg.evaluate(()=>getComputedStyle(document.body).position!=='fixed'),'Danach ist der Hintergrund wieder frei');
  // v3.57: Cara (nicht in der Gruppe) scannt → „Hier hast du gespielt“
  const C='33333333-0000-4000-8000-000000000003';
  await pg.evaluate(c=>{ __fake.DB.players.push({id:c,user_id:c,nickname:'Cara',kind:'account'}); __fake.persist(); localStorage.setItem('__fakeuid', c) }, C);
  await pg.goto('http://127.0.0.1:8155/?t='+code,{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  await pg.evaluate(()=>{ L=null; go('groups') }); await pg.waitForTimeout(400);
  await pg.evaluate(()=>{ GR.open=null; TQ.rows={}; TQ.at={}; renderGroups() }); await pg.waitForTimeout(900);
  ok(/Hier hast du gespielt/.test(await pg.textContent('#groupsBody')) && /Keller/.test(await pg.textContent('#groupsBody')),'Mitspielerin ohne Gruppe: Karte „Hier hast du gespielt“');
  await pg.click('.tqrow'); await pg.waitForTimeout(500);
  const dc=await pg.textContent('.dlg .dbtns');
  ok(/Tischbuch/.test(dc) && !/Zusammenführen|Löschen/.test(dc),'… nur ansehen, nicht verwalten');
  await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(200);
  // v3.57: Oli legt den Tisch versehentlich ein zweites Mal an und führt zusammen
  await pg.evaluate(a=>localStorage.setItem('__fakeuid', a), ME);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>{ L=null; go('groups') }); await pg.waitForTimeout(400);
  await pg.evaluate(()=>{ GR.open=null; TQ.rows={}; renderGroups() }); await pg.waitForTimeout(700);
  await pg.click('#tqNewOwn'); await pg.waitForTimeout(250);
  ok(/schon ein QR-Code der KickerApp/.test(await pg.textContent('.dlg')),'Anlegen: Hinweis „erst scannen, sonst doppelt“');
  await pg.fill('.dlg .dinput','Keller 2'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(250);
  await pg.click('.dlg .pickrow[data-t="leonhart"]'); await pg.waitForTimeout(700);
  await pg.click('.dlg .dbtns button:has-text("Zusammenführen")'); await pg.waitForTimeout(500);
  ok(/Keller/.test(await pg.textContent('.dlg .picklist')) && !/Keller 2/.test(await pg.textContent('.dlg .picklist')),'Zusammenführen: Auswahl ohne sich selbst');
  await pg.screenshot({path:'/tmp/qrt/z2_merge.png'});
  await pg.click('.dlg .pickrow[data-m]'); await pg.waitForTimeout(300);
  ok(/lässt sich nicht rückgängig/.test(await pg.textContent('.dlg')),'… Rückfrage vor dem Zusammenführen');
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(600);
  const mg=await pg.evaluate(()=>__fake.merge), kid=await pg.evaluate(()=>__fake.DB.kicker_tables.find(t=>t.name==='Keller').id);
  ok(mg && mg.p_into===kid && !(await pg.evaluate(()=>__fake.DB.kicker_tables.some(t=>t.name==='Keller 2'))),'table_merge: „Keller 2“ geht in „Keller“ auf');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
