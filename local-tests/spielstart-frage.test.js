/* Browsertest: Spielstart-Frage (v3.70) – „Spiel starten“ fragt: Tischlobby oder Freies Spiel (mit Erklärtexten);
   Tischlobby → Tisch wählen (Meine Tische, Suche, Nähe, neu anlegen) → Einstieg ohne QR-Code. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002', G='99990000-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8192,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844},geolocation:{latitude:48.41,longitude:9.98},permissions:['geolocation']});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(u=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u); localStorage.setItem('__newstart','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, ME);
  await pg.goto('http://127.0.0.1:8192/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([a,b,g])=>{const D=__fake.DB;
    D.players.push({id:a,user_id:a,nickname:'Oli',kind:'account'},{id:b,user_id:b,nickname:'Basti',kind:'account'});
    D.groups.push({id:g,name:'Büro',invite_code:'ABCD2345'}); D.group_members.push({group_id:g,player_id:a,role:'owner'});
    D.kicker_tables=[
      {id:'t1',name:'Keller',code:'TQ000001',group_id:g,model:'leonhart',created_by:a,locked:false,place:{name:'Büro Ulm',city:'Ulm',lat:48.40,lon:9.99},listed:true},
      {id:'t3',name:'Daheim',code:'TQ000003',model:'leonhart',created_by:a,locked:false},
      {id:'t4',name:'Kneipe Tisch 1',code:'TQ000004',model:'leonhart',created_by:b,locked:false,place:{name:'Kneipe Rössle',city:'Berlin',lat:52.52,lon:13.40},listed:true},
      {id:'t5',name:'Heimkeller B',code:'TQ000095',model:'leonhart',created_by:b,locked:false,place:{name:'Zuhause B',city:'Ulm',lat:48.41,lon:9.98},listed:false}]; __fake.persist()},[ME,B,G]);
  const fresh=async()=>{ await pg.evaluate(()=>{const D=__fake.DB; ['lobbies','lobby_members','matches','match_players'].forEach(k=>{if(D[k])D[k].length=0}); __fake.persist()});
    await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800); await pg.evaluate(()=>go('play')); await pg.waitForTimeout(700) };
  const lobs=()=>pg.evaluate(()=>__fake.DB.lobbies.map(l=>({t:l.table_id||null,s:l.state})));
  await fresh();

  // Frage erscheint
  await pg.click('#pLobby'); await pg.waitForTimeout(400);
  let t=(await pg.textContent('.dsheet')).replace(/\s+/g,' ');
  ok(/Wie willst du spielen/.test(t)&&/Tischlobby/.test(t)&&/Freies Spiel/.test(t),'Frage mit den zwei Wegen');
  ok(/Empfohlen/.test(t)&&/Tischstatistik/.test(t),'Tischlobby ist empfohlen und nennt die Tischstatistik');
  ok(!(await pg.isVisible('.sthelp')),'Erklärtext zunächst zu');
  await pg.click('.stwrap:nth-of-type(1) .stinfo'); await pg.waitForTimeout(150);
  t=(await pg.textContent('.dsheet')).replace(/\s+/g,' ');
  ok(await pg.isVisible('.sthelp')&&/Rangliste am Tisch/.test(t)&&/Rekorde/.test(t),'(i) zeigt, was man am Tisch bekommt');
  await pg.click('.stwrap:nth-of-type(2) .stinfo'); await pg.waitForTimeout(150);
  ok(/keine Tisch-Rangliste/.test((await pg.textContent('.dsheet')).replace(/\s+/g,' ')),'(i) bei Freies Spiel: was fehlt');
  ok(!(await pg.isVisible('.dbtns [data-i="0"]'))&&!(await pg.isVisible('.dbtns [data-i="1"]'))&&await pg.isVisible('.dbtns [data-i="2"]'),'Unten nur „Abbrechen“');
  await pg.screenshot({path:'/tmp/spielstart-frage.png'});
  await pg.click('.dbtns [data-i="2"]'); await pg.waitForTimeout(300);
  ok(!(await pg.$('.dlg'))&&(await lobs()).length===0,'Abbrechen: keine Lobby');

  // Freies Spiel
  await pg.click('#pLobby'); await pg.click('[data-st="free"]'); await pg.waitForTimeout(900);
  let lb=await lobs();
  ok(lb.length===1&&lb[0].t===null,'Freies Spiel: Lobby ohne Tisch');

  // Tischlobby: Meine Tische
  await fresh();
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(700);
  t=(await pg.textContent('.dsheet')).replace(/\s+/g,' ');
  ok(/An welchem Tisch/.test(t)&&/Meine Tische/.test(t)&&/Keller/.test(t)&&/Daheim/.test(t)&&!/Kneipe Tisch 1/.test(t),'Tischwahl: Meine Tische (eigener privater Tisch dabei, fremder nicht)');
  ok(/Neuen Tisch anlegen/.test(t),'„Neuen Tisch anlegen“ steht da');
  await pg.click('#ptList [data-txp="t1"]'); await pg.waitForTimeout(900);
  lb=await lobs();
  ok(lb.length===1&&lb[0].t==='t1'&&(await pg.evaluate(()=>__fake.enterId))==='t1','Tisch „Keller“ gewählt: Lobby am Tisch, Einstieg per Tisch-ID');
  ok(!(await pg.$('.dlg')),'Dialog ist zu');
  // Verlassen: offen sichtbar (nicht unter „Mehr“), auch als Einziger am Tisch
  ok(await pg.isVisible('#lobGone')&&/Tisch verlassen/.test(await pg.textContent('#lobGone')),'Allein am Tisch: „Tisch verlassen“ steht offen da');
  await pg.click('#lobGone'); await pg.waitForTimeout(300);
  ok(/Tisch verlassen\?/.test(await pg.textContent('.dsheet'))&&/QR-Code am Tisch/.test(await pg.textContent('.dsheet')),'Rückfrage nennt den Weg zurück');
  await pg.click('.dbtns .primary'); await pg.waitForTimeout(900);
  ok(await pg.isVisible('#pLobby'),'Nach dem Verlassen: zurück auf „Spiel starten“');
  ok(await pg.evaluate(()=>__fake.DB.lobby_members.every(m=>m.left_at)),'Austritt eingetragen');

  // Suche findet gelisteten fremden Tisch, nicht den ungelisteten
  await fresh();
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(500);
  await pg.fill('#ptQ','keller'); await pg.waitForTimeout(800);
  t=await pg.textContent('#ptList');
  ok(/Keller/.test(t)&&!/Heimkeller B/.test(t),'Suche „keller“: gelisteter Tisch ja, nicht gelisteter Tisch nein');
  await pg.fill('#ptQ','rö'); await pg.waitForTimeout(800);
  t=await pg.textContent('#ptList');
  ok(/Gefunden/.test(t)&&/Kneipe Tisch 1/.test(t)&&/Kneipe Rössle, Berlin/.test(t),'Suche „rö“: fremder gelisteter Tisch');
  await pg.click('#ptList [data-txp="t4"]'); await pg.waitForTimeout(900);
  lb=await lobs();
  ok(lb.length===1&&lb[0].t==='t4','Fremder Tisch ohne QR-Code: Lobby am Tisch eröffnet');

  // In der Nähe
  await fresh();
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(500);
  await pg.click('#ptNear'); await pg.waitForTimeout(900);
  t=(await pg.textContent('#ptList')).replace(/\s+/g,' ');
  ok(/In der Nähe/.test(t)&&/Keller/.test(t)&&/km/.test(t)&&!/Heimkeller B/.test(t),'In der Nähe: sortiert mit Entfernung, ohne ungelistete Tische: '+t.slice(0,90));
  ok((await pg.evaluate(()=>__fake.search)).p_lat===48.41,'Standort geht an die Suche');
  await pg.click('#ptNear'); await pg.waitForTimeout(500);
  ok(/Meine Tische/.test(await pg.textContent('#ptList')),'Nähe aus: zurück zu Meine Tische');

  // Neuer Tisch
  await pg.click('#ptNew'); await pg.waitForTimeout(400);
  ok(/Tisch anlegen/.test(await pg.textContent('.dsheet')),'„Neuen Tisch anlegen“ öffnet das Formular');
  await pg.fill('.dsheet .dinput','Neuer Tisch 9'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(500);
  await pg.click('.dlg [data-t="leonhart"]'); await pg.waitForTimeout(1000);
  lb=await lobs();
  const nt=await pg.evaluate(()=>__fake.DB.kicker_tables.find(x=>x.name==='Neuer Tisch 9'));
  ok(nt&&lb.length===1&&lb[0].t===nt.id,'Neuer Tisch angelegt und gleich dort eine Lobby eröffnet');

  // QR-Code scannen statt Liste
  await fresh();
  await pg.evaluate(()=>{window.qrScan=async()=>'T:TQ000004'});
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(500);
  ok(await pg.isVisible('#ptScan')&&/QR-Code am Tisch scannen/.test(await pg.textContent('#ptScan')),'Tischwahl hat „QR-Code am Tisch scannen“');
  await pg.click('#ptScan'); await pg.waitForTimeout(900);
  lb=await lobs();
  ok(lb.length===1&&lb[0].t==='t4'&&(await pg.evaluate(()=>__fake.enterId))!=='t4','Tisch-QR gescannt: Lobby am Tisch (per Code, nicht per ID)');
  await fresh();
  await pg.evaluate(()=>{window.qrScan=async()=>'123456'});
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(500);
  await pg.click('#ptScan'); await pg.waitForTimeout(500);
  ok((await lobs()).length===0&&/kein Tisch-QR-Code/.test(await pg.$$eval('.toast',a=>a.map(x=>x.textContent).join('|'))),'Anderer QR-Code: Hinweis, keine Lobby');
  await pg.click('.dbtns [data-i="0"]'); await pg.waitForTimeout(200);

  // Abbrechen in der Tischwahl
  await fresh();
  await pg.click('#pLobby'); await pg.click('[data-st="table"]'); await pg.waitForTimeout(500);
  await pg.click('.dbtns [data-i="0"]'); await pg.waitForTimeout(300);
  ok((await lobs()).length===0&&!(await pg.$('.dlg')),'Abbrechen in der Tischwahl: keine Lobby');

  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
