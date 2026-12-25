/* Browsertest: Lobby und Beitritt per Code (Schritt 3b).
   Zwei Personen nacheinander in derselben Umgebung: Der Ersatz-Client behält
   Datenbank und angemeldetes Konto über einen Neustart hinweg, dadurch lässt
   sich zwischen Host und Mitspieler hin- und herwechseln. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});

const HOST='11111111-0000-4000-8000-000000000001';
const GUEST2='22222222-0000-4000-8000-000000000002';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};

(async()=>{
  await new Promise(r=>srv.listen(8117,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});

  // Als wer sind wir angemeldet? Setzt Token, Konto im Ersatz-Client und Modus.
  const asUser=async(uid)=>{
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8117/',{waitUntil:'networkidle'});
    await pg.waitForTimeout(800);
    await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
    await pg.waitForTimeout(400);   // Profil wird im Hintergrund nachgeladen
  };
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const txt=sel=>pg.textContent(sel);
  const setNick=async(name)=>{
    await pg.waitForSelector('#pNick',{timeout:8000});
    await pg.click('#pNick'); await pg.waitForTimeout(250);
    await pg.fill('.dlg .dinput',name); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(500);
  };

  console.log('== Host öffnet eine Lobby ==');
  await asUser(HOST);
  await setNick('Olli');
  ok((await txt('#playBody')).includes('Neues Spiel'),'Host hat ein Profil');
  await pg.click('#pcMode button:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('#pcDetail button:has-text("Erweitert")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  ok(await pg.isVisible('#pLineup'),'Bei „Nur Gäste“ gibt es die Aufstellung');
  await pg.click('#pcInvite button:has-text("Per Code")'); await pg.waitForTimeout(250);
  ok(!(await pg.$('#pLineup')),'Bei „Per Code“ verschwindet die Aufstellung');
  ok(await pg.isVisible('#pLobby'),'Knopf heißt jetzt „Lobby öffnen“');
  await pg.click('#pLobby'); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Lobby-Bildschirm offen');
  const code=(await txt('#lobCode b')).trim();
  ok(/^\d{6}$/.test(code),'Sechsstelliger Code wird angezeigt: '+code);
  ok((await pg.$$('#lobBody .lpseat.free')).length>=1,'Freie Plätze sind ausgewiesen');
  ok(!(await pg.$('#lobStart'))&&await pg.isVisible('#lobFill'),'Kein Start, solange Plätze frei sind');
  ok(await pg.isVisible('#lobClose'),'Host kann die Lobby schließen');

  console.log('== Mitspieler tritt bei ==');
  await asUser(GUEST2);
  await setNick('Basti');
  ok((await txt('#playBody')).includes('Mitspielen'),'Mitspieler sieht den Beitritts-Bereich');
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(250);
  await pg.evaluate(c=>{for(const d of String(c))document.querySelector('.kp [data-k=\"'+d+'\"]').click()},'000000'); await pg.waitForTimeout(250); await pg.waitForTimeout(600);
  ok(!(await vis('lobby')),'Falscher Code führt nirgendwohin');
  const dlgTxt=(await pg.textContent('.dlg')).replace(/\s+/g,' ');
  ok(/Keine Lobby gefunden/.test(dlgTxt)&&dlgTxt.includes('000000'),'Falscher Code: klarer Dialog „Keine Lobby gefunden“');
  ok(!/abgelaufen|läuft schon|existiert nicht/.test(dlgTxt),'…ohne zu verraten, ob es den Code gibt');
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300);

  await pg.click('#pJoinBtn'); await pg.waitForTimeout(250);
  await pg.evaluate(c=>{for(const d of String(c))document.querySelector('.kp [data-k=\"'+d+'\"]').click()},code); await pg.waitForTimeout(250); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Mit richtigem Code in der Lobby');
  const jb=await txt('#lobBody');
  ok(!!(await pg.$('#lobBody .lpseat.me')),'Mitspieler sieht sich am Tisch');
  ok(!jb.includes('Code zum Beitreten'),'Mitspieler sieht den Code NICHT');
  ok(jb.includes('Olli')&&jb.includes('Basti'),'Beide stehen in der Aufstellung');
  ok(await pg.isVisible('#lobFill'),'Ohne Host: auch der Mitspieler kann Plätze besetzen (v3.66)');
  ok(await pg.isVisible('#lobLeave'),'Mitspieler kann verlassen');
  ok((await pg.$$('#lobBody .lbtn')).length===0,'Mitspieler kann nichts umstellen');

  console.log('== Host sieht den Beitritt ==');
  await asUser(HOST);
  ok((await txt('#pRunning')).includes('Lobby ist offen')||(await txt('#pRunning')).includes('Deine Lobby'),
     'Offene Lobby wird beim Start angeboten');
  await pg.click('#pResume'); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Host zurück in der Lobby');
  const hb=await txt('#lobBody');
  ok(hb.includes('Basti'),'Beigetretener steht in der Aufstellung');
  ok(hb.includes('zählt'),'Wer zählt, ist markiert');
  ok(!(await pg.$('#lobStart')),'Noch immer zwei Plätze frei');

  console.log('== Host ordnet zu und füllt mit Gästen auf ==');
  // Basti landete in Team 2 – Team wechseln und wieder zurück
  const t2before=await pg.$$eval('#lobBody .lpth b',e=>e.map(x=>x.textContent));
  ok(t2before.join()==='Team 1,Team 2','Beide Teams werden gezeigt');
  const bp=await pg.evaluate(()=>__fake.DB.players.find(p=>p.nickname==='Basti').id);
  await pg.click('#lobBody .lpseat[data-pid="'+bp+'"]'); await pg.waitForTimeout(300); await pg.click('.dlg .dbtns button:has-text("Ins Team")'); await pg.waitForTimeout(600);
  ok((await pg.$$('#lobBody .lpseat')).length===4,'Vier Plätze (zwei besetzt, zwei frei)');
  await pg.click('#lobBody .lpseat[data-pid="'+bp+'"]'); await pg.waitForTimeout(300); await pg.click('.dlg .dbtns button:has-text("Ins Team")'); await pg.waitForTimeout(600);

  for(const name of ['Jan','Mara']){
    await pg.click('#lobBody .lpseat.free >> nth=0'); await pg.waitForTimeout(300); await pg.click('.dlg .dbtns button:has-text("Gast einsetzen")'); await pg.waitForTimeout(350);
    if(await pg.$('.dlg .picklist')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) }   // Neuer Gast (ohne Gäste direkt)
    await pg.fill('.dlg .dinput',name); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700);
  }
  const voll=await txt('#lobBody');
  ok(voll.includes('Jan')&&voll.includes('Mara'),'Gäste sind eingesetzt');
  ok(!voll.includes('Noch frei'),'Keine freien Plätze mehr');
  await pg.screenshot({path:path.join(require('os').tmpdir(),'lobby.png')});

  console.log('== Starten ==');
  const dis=await pg.isDisabled('#lobStart');
  if(dis) console.log('     Hinweis:', (await txt('#lobBody')).slice(-160));
  ok(!dis,'Start jetzt möglich');
  await pg.click('#lobStart'); await pg.waitForTimeout(1000);
  ok(await vis('match'),'Host landet im Zählbildschirm');
  ok((await pg.$$('#mArea .ptile')).length===4,'Vier Kacheln');
  ok(await pg.evaluate(()=>__fake.DB.matches.some(m=>m.state==='running'&&m.join_code===null)),
     'Code ist mit dem Start entwertet');

  console.log('== Zählen und Ergebnis ==');
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(300) }
  await pg.waitForTimeout(300);
  ok((await txt('#mHead')).includes('Satz 2'),'Satz 1 ist durch');
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(300) }
  await pg.waitForTimeout(600);
  ok(await vis('msummary'),'Auswertung erscheint');
  await (await pg.$('#msumDone') ? pg.click('#msumDone') : pg.click('#msumNext').then(()=>pg.waitForTimeout(1000)).then(async()=>{ { await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); if(await pg.$('#lobClose')) await pg.click('#lobClose') } })); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(600);

  console.log('== Mitspieler sieht das Ergebnis ==');
  await asUser(GUEST2);
  const recent=await txt('#playBody');
  ok(recent.includes('Letzte Spiele'),'Mitspieler hat eine Spielliste');
  ok(recent.includes(' gegen '),'Spielliste zeigt, wer gegen wen gespielt hat');
  ok(recent.includes('2 : 0'),'Ergebnis stimmt');

  console.log('== Verlassen ==');
  await asUser(HOST);
  await pg.click('#pcInvite button:has-text("Per Code")').catch(()=>{});
  await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(800);
  const code2=(await txt('#lobCode b')).trim();
  await asUser(GUEST2);
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(250);
  await pg.evaluate(c=>{for(const d of String(c))document.querySelector('.kp [data-k=\"'+d+'\"]').click()},code2); await pg.waitForTimeout(250); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'In der zweiten Lobby');
  await pg.click('#lobLeave'); await pg.waitForTimeout(250);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700);
  ok(await vis('lobby')&&!!(await pg.$('#lobBody .lpchip.me')),'Nach „Auf die Bank“ bleibt man in der Lobby');
  ok(await pg.evaluate(()=>__fake.DB.match_players.filter(p=>p.match_id===__fake.DB.matches.slice(-1)[0].id).length===1),
     'Nur noch der Host in der Lobby');

  console.log('== Lobby schließen ==');
  await asUser(HOST);
  await pg.click('#pResume'); await pg.waitForTimeout(800);
  await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); await pg.click('#lobClose'); await pg.waitForTimeout(250);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700);
  ok(await vis('play'),'Nach dem Schließen zurück');
  ok(await pg.evaluate(()=>__fake.DB.matches.slice(-1)[0].state==='cancelled'),'Offenes Spiel ist abgebrochen');
  ok(await pg.evaluate(()=>__fake.DB.lobbies.slice(-1)[0].state==='closed'&&__fake.DB.lobbies.slice(-1)[0].code===null),'Lobby zu, Code entwertet');

  console.log(errs.length?'\nFEHLER IM BROWSER:\n'+errs.join('\n'):'\nKeine Browser-Fehler');
  console.log(fails?'FEHLGESCHLAGEN: '+fails:'ALLE OK');
  await br.close(); srv.close(); process.exit(fails||errs.length?1:0);
})();
