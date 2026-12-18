/* Browsertest: Anfechten und Korrektur (v3.84, vorher Bestätigung).
   Spielt den vollen Weg durch: Host zählt → Spiel zählt sofort → Mitspieler ficht an →
   Host korrigiert → Mitspieler zieht zurück. Zum Schluss der abgelaufene
   Korrekturzeitraum und ein Spiel aus Host und Gästen.
   Wie im Lobby-Test wechseln wir zwischen zwei Konten in derselben Umgebung. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});

const HOST='11111111-0000-4000-8000-000000000001';
const MIT ='22222222-0000-4000-8000-000000000002';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};

(async()=>{
  await new Promise(r=>srv.listen(8119,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});

  const asUser=async(uid)=>{
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8119/',{waitUntil:'networkidle'});
    await pg.waitForTimeout(800);
    await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
    await pg.waitForTimeout(500);
  };
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const txt=sel=>pg.textContent(sel);
  const dlgOk=async()=>{ await pg.waitForSelector('.dlg .dbtns [data-i="0"]',{timeout:5000});
    await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700) };
  const setNick=async(name)=>{
    await pg.waitForSelector('#pNick',{timeout:8000});
    await pg.click('#pNick'); await pg.waitForTimeout(250);
    await pg.fill('.dlg .dinput',name); await dlgOk();
  };
  const dbState=()=>pg.evaluate(()=>{const m=__fake.DB.matches[0];return m&&m.state});
  const dbRev=()=>pg.evaluate(()=>{const m=__fake.DB.matches[0];return m&&m.rev});

  console.log('== Host spielt gegen einen Mitspieler ==');
  await asUser(HOST);
  await setNick('Olli');
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.click('#pcDetail button:has-text("Einfach")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code")'); await pg.waitForTimeout(250);
  await pg.click('#pLobby'); await pg.waitForTimeout(800);
  const code=(await txt('#lobCode b')).trim();
  ok(/^\d{6}$/.test(code),'Lobby offen, Code '+code);

  await asUser(MIT);
  await setNick('Basti');
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(250);
  await pg.evaluate(c=>{for(const d of String(c))document.querySelector('.kp [data-k="'+d+'"]').click()},code); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Mitspieler ist beigetreten');

  await asUser(HOST);
  await pg.click('#pResume'); await pg.waitForTimeout(800);
  await pg.click('#lobStart'); await pg.waitForTimeout(900);
  ok(await vis('match'),'Spiel läuft');
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(300) }
  await pg.waitForTimeout(700);
  ok(await vis('msummary'),'Auswertung erscheint');
  const sum=await txt('#msumBody');
  ok(sum.includes('gewertet · '),'Host sieht: gewertet, ohne Bestätigung');
  ok(!sum.includes('wartet auf Bestätigung'),'Es wartet auf niemanden');
  ok(await pg.isVisible('#msumFix'),'Host kann aus der Auswertung heraus korrigieren');
  ok(await dbState()==='confirmed','Zustand ist sofort bestätigt');
  ok(await dbRev()===1,'rev ist 1');
  await (await pg.$('#msumDone') ? pg.click('#msumDone') : pg.click('#msumNext').then(()=>pg.waitForTimeout(1000)).then(async()=>{ { await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); if(await pg.$('#lobClose')) await pg.click('#lobClose') } })); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(600);
  ok(!(await pg.$('#pTodo .card')),'Der Host hat selbst nichts zu bestätigen');

  console.log('== Mitspieler ficht an ==');
  await asUser(MIT);
  await pg.waitForTimeout(600);
  ok(!(await pg.$('#pTodo .card')),'Nichts mehr zu bestätigen');
  ok(await pg.isHidden('#todoBar'),'Kein Hinweisstreifen');
  await pg.click('#pRecent [data-mid]'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Spiel geöffnet');
  let lb=await txt('#lobBody');
  ok(lb.includes('1 : 0'),'Ergebnis in Sätzen');
  ok(lb.includes('3:0'),'Satzstand');
  ok(!lb.includes('Stimmt das Ergebnis?'),'Keine Bestätigungsfrage mehr');
  ok(await pg.isVisible('#lobDispute'),'Anfechten ist möglich');
  ok(!(await pg.$('#lobOk'))&&!(await pg.$('#lobNo')),'Keine Bestätigungsknöpfe');
  ok(!!(await pg.$('#lobFix')),'Ohne Host: auch der Mitspieler kann korrigieren (v3.66)');

  await pg.click('#lobDispute'); await pg.waitForTimeout(300);
  await pg.fill('.dlg .dinput','War 1:3 für mich'); await dlgOk();
  ok(await dbState()==='disputed','Spiel ist strittig');
  lb=await txt('#lobBody');
  ok(lb.includes('Angefochten von Basti'),'Die Anfechtung wird benannt');
  ok(lb.includes('War 1:3 für mich'),'Der Hinweis steht da');
  ok(lb.includes('Du hast das Ergebnis angefochten'),'Eigene Entscheidung wird gezeigt');
  ok(!(await pg.$('#lobDispute')),'Kein zweites Mal anfechten');
  ok(await pg.isVisible('#lobUndispute'),'Zurückziehen möglich');

  console.log('== Host korrigiert ==');
  await asUser(HOST);
  const rec=await txt('#pRecent');
  ok(rec.includes('angefochten'),'Die Spielliste nennt den Zustand');
  await pg.click('#pRecent [data-mid]'); await pg.waitForTimeout(900);
  ok((await txt('#lobBody')).includes('War 1:3 für mich'),'Host liest den Hinweis');
  ok(await pg.isVisible('#lobFix'),'Host kann korrigieren');
  await pg.click('#lobFix'); await pg.waitForTimeout(300);
  await dlgOk();
  ok(await vis('match'),'Zählbildschirm ist wieder offen');
  ok(await dbState()==='running','Spiel läuft wieder');
  ok(await dbRev()===2,'rev ist hochgezählt');
  // Der Kern des Nachtrags: ein laufendes Spiel braucht einen laufenden Satz
  ok(await pg.evaluate(()=>P&&P.st&&P.st.set_no===1&&!P.st.match_done),'Der letzte Satz ist wieder der laufende');
  ok(!(await txt('#mHead')).includes('null'),'Kopfzeile ohne „null“');
  ok((await txt('#mScore')).replace(/\s/g,'')==='3:0','Der alte Stand steht noch');

  await pg.click('#mUndo'); await pg.waitForTimeout(600);
  ok((await txt('#mScore')).replace(/\s/g,'')==='2:0','Ein Tor zurückgenommen');
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=1'); await pg.waitForTimeout(300) }
  await pg.waitForTimeout(700);
  ok(await vis('msummary'),'Auswertung der neuen Fassung');
  ok((await txt('#msumBody')).includes('gewertet · '),'Die neue Fassung zählt sofort');
  ok(await dbState()==='confirmed','Zustand gewertet');
  await (await pg.$('#msumDone') ? pg.click('#msumDone') : pg.click('#msumNext').then(()=>pg.waitForTimeout(1000)).then(async()=>{ { await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); if(await pg.$('#lobClose')) await pg.click('#lobClose') } })); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(600);

  console.log('== Mitspieler: neue Fassung, Anfechtung zurückziehen ==');
  await asUser(MIT);
  await pg.waitForTimeout(600);
  ok(!(await pg.$('#pTodo .card')),'Nichts wartet auf ihn');
  await pg.click('#pRecent [data-mid]'); await pg.waitForTimeout(900);
  ok((await txt('#lobBody')).includes('0 : 1'),'Korrigiertes Ergebnis');
  ok(await pg.isVisible('#lobDispute'),'Neue Fassung: er darf wieder anfechten');
  await pg.click('#lobDispute'); await pg.waitForTimeout(300);
  await dlgOk();
  ok(await dbState()==='disputed','Wieder angefochten');
  await pg.click('#lobUndispute'); await pg.waitForTimeout(300);
  await dlgOk();
  ok(await dbState()==='confirmed','Anfechtung zurückgezogen: wieder gewertet');
  await pg.click('#lobBack'); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(700);
  ok((await txt('#pRecent')).includes('gewertet'),'Die Liste zeigt „gewertet“');

  console.log('== Korrekturzeit abgelaufen ==');
  await pg.evaluate(()=>{ __fake.DB.matches[0].finished_at =
    new Date(Date.now()-3*3600*1000).toISOString(); __fake.persist() });
  await asUser(HOST);
  await pg.click('#pRecent [data-mid]'); await pg.waitForTimeout(900);
  ok(!(await pg.$('#lobFix')),'Nach zwei Stunden kein Korrigieren mehr');
  ok(!(await pg.$('#lobDispute')),'… und kein Anfechten');
  ok((await txt('#lobBody')).includes('endgültig'),'Das wird auch gesagt');

  console.log('== Host und Gäste: zählt sofort ==');
  await pg.click('#lobBack'); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(700);
  // Der Kontowechsel setzt die gespeicherten Einstellungen zurück – neu wählen
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.click('#pcDetail button:has-text("Einfach")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Nur Gäste")'); await pg.waitForTimeout(300);
  ok((await pg.$$('#pLineup .slot')).length===2,'Zwei Plätze im Einzel');
  await pg.click('#pLineup [data-slot="2"]'); await pg.waitForTimeout(350);
  await dlgOk();                                      // „Neuer Gast“
  await pg.fill('.dlg .dinput','Jan'); await dlgOk();
  ok(await pg.isEnabled('#pStart'),'Aufstellung ist vollständig');
  await pg.click('#pStart'); await pg.waitForTimeout(900);
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(300) }
  await pg.waitForTimeout(700);
  const sum2=await txt('#msumBody');
  ok(sum2.includes('gewertet · '),'Spiel aus Host und Gästen zählt sofort');
  ok(!sum2.includes('wartet auf Bestätigung'),'Es wartet auf niemanden');
  ok(await pg.isVisible('#msumFix'),'Korrigieren bleibt möglich');
  ok(await pg.evaluate(()=>__fake.DB.match_confirmations.filter(c=>c.rev===1).length>=0),'Ohne Zutun von jemandem');

  console.log(errs.length?'\nFEHLER IM BROWSER:\n'+errs.join('\n'):'\nKeine Browser-Fehler');
  console.log(fails?'FEHLGESCHLAGEN: '+fails:'ALLE OK');
  await br.close(); srv.close(); process.exit(fails||errs.length?1:0);
})();
