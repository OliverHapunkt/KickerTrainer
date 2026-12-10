/* Browsertest: Lobby-Abend (v3.32).
   Vier Konten nacheinander in derselben Umgebung (wie lobby-beitritt.test.js).
   Was ein anderes Handy gleichzeitig tut, wird im selben Tab als dessen Konto
   über den Ersatz-Client aufgerufen (asOther). */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});

const H='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002',
      C='33333333-0000-4000-8000-000000000003', D='44444444-0000-4000-8000-000000000004', E='55555555-0000-4000-8000-000000000005';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};

(async()=>{
  await new Promise(r=>srv.listen(8143,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ window.__noNet=false;
    Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get(){return !window.__noNet}}) });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  let cur=null;
  const asUser=async(uid)=>{
    cur=uid;
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8143/',{waitUntil:'networkidle'});
    await pg.waitForTimeout(800);
    await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
    await pg.waitForTimeout(400);
  };
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const txt=sel=>pg.textContent(sel);
  const toasts=()=>pg.$$eval('.toast',t=>t.map(x=>x.textContent).join(' | '));
  const setNick=async(name)=>{
    await pg.waitForSelector('#pNick',{timeout:8000});
    await pg.click('#pNick'); await pg.waitForTimeout(250);
    await pg.fill('.dlg .dinput',name); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(500);
  };
  const join=async(code)=>{
    await pg.click('#pJoinBtn'); await pg.waitForTimeout(250);
    await pg.evaluate(c=>{for(const d of String(c))document.querySelector('.kp [data-k=\"'+d+'\"]').click()},code); await pg.waitForTimeout(250); await pg.waitForTimeout(800);
    if(await pg.$('.dlg .dbtns')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) }
  };
  // Aufruf als anderes Handy (anderes Konto), danach wieder als ich
  const asOther=(uid,fn,args)=>pg.evaluate(async([u,me,fn,args])=>{
    __fake.setUid(u); try{ const sb=await sbInit(); const r=await sb.rpc(fn,args); return r.error?r.error.message:'ok' }
    finally{ __fake.setUid(me) } },[uid,cur,fn,args]);
  const DB=f=>pg.evaluate(f);
  const pid=n=>pg.evaluate(n=>__fake.DB.players.find(p=>p.nickname===n).id, n);
  const mid=()=>DB(()=>__fake.DB.matches.slice(-1)[0].id);
  const miScore=()=>pg.$$eval('#miScore .miteam b',b=>b.map(x=>x.textContent).join(':'));
  const goals=()=>DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return __fake.DB.goals.filter(g=>g.match_id===m.id)});


  const dlgBtn=t=>pg.click('.dlg .dbtns button:has-text("'+t+'")');
  const lob=()=>txt('#lobBody');
  const code=async()=>(await pg.$('#lobCode') ? await txt('#lobCode b') : '').trim();

  console.log('== Host öffnet die Lobby ==');
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Lobby offen');
  await pg.click('#lobCode'); await pg.waitForTimeout(300);
  ok((await pg.textContent('.dlg')).includes('Neuen Code erzeugen'),'Code-Pille: Code und „Neuen Code erzeugen“'); await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(200);
  const c1=await code(); ok(/^\d{6}$/.test(c1),'6-stelliger Code '+c1);
  ok(!(await lob()).includes('Niemand auf der Bank'),'Leere Bank: keine Bank-Karte');

  console.log('== Spieler kommen ==');
  await asUser(B); await setNick('Basti'); await join(c1);
  ok(await vis('lobby')&&!!(await pg.$('#lobBody .lpseat.me')),'Basti spielt (freier Platz)');
  await asUser(C); await setNick('Cleo'); await join(c1);
  ok(!!(await pg.$('#lobBody .lpchip.me')),'Cleo sitzt auf der Bank');
  ok((await toasts()).includes('Bank'),'Hinweis Bank');
  ok((await lob()).includes('Ich bin weg'),'Cleo kann gehen');
  await asUser(E); await setNick('Troll'); await join(c1);

  console.log('== Rausnehmen (ohne Sperre), neuer Code ==');
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok((await lob()).includes('Cleo')&&(await lob()).includes('Troll'),'Host sieht die Bank');
  await pg.click('#lobBody .lpchip[data-pid="'+await pid('Troll')+'"]'); await pg.waitForTimeout(300); await dlgBtn('Aus der Lobby nehmen'); await pg.waitForTimeout(300); await dlgBtn('Rausnehmen'); await pg.waitForTimeout(700);
  ok(!(await lob()).includes('Troll'),'Troll ist weg');
  await pg.click('#lobCode'); await pg.waitForTimeout(300); await dlgBtn('Neuen Code erzeugen'); await pg.waitForTimeout(300); await dlgBtn('Neuer Code'); await pg.waitForTimeout(700);
  const c2=await code(); ok(c2!==c1,'Neuer Code '+c2);
  await asUser(E); await join(c1);
  ok(!(await vis('lobby')),'Troll kommt mit dem alten Code nicht mehr rein');
  await asUser(D); await setNick('Dani'); await join(c1);
  ok(!(await vis('lobby')),'Alter Code gilt nicht mehr');
  await join(c2); ok(await vis('lobby'),'Dani mit neuem Code drin');

  console.log('== Spiel 1 ==');
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  await pg.click('#lobStart'); await pg.waitForTimeout(900);
  ok(await vis('match'),'Olli gegen Basti läuft');
  for(let i=0;i<3;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(200) }
  await pg.waitForTimeout(900);
  ok((await txt('#msumBody')).includes('Zurück zur Lobby')&&!(await txt('#msumBody')).includes('Lobby schließen'),'Ergebnis: nur „Zurück zur Lobby“');
  await pg.click('#msumNext'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Zurück in der Lobby');
  ok((await lob()).includes('Abend · 1 Spiel'),'Abend-Tabelle mit 1 Spiel');
  ok((await lob()).includes('👑 Olli'),'Olli führt');
  ok((await code())===c2,'Code bleibt gleich');

  console.log('== Wechsel: Basti raus, Cleo rein ==');
  await pg.click('#lobBody .lpseat[data-pid="'+await pid('Basti')+'"]'); await pg.waitForTimeout(300); await dlgBtn('Auf die Bank'); await pg.waitForTimeout(700);
  ok((await lob()).includes('Bank'),'Basti auf der Bank');
  await pg.click('#lobBody .lpchip[data-pid="'+await pid('Cleo')+'"]'); await pg.waitForTimeout(300); await dlgBtn('In Team'); await pg.waitForTimeout(700);
  ok(!(await pg.evaluate(()=>document.querySelector('#lobStart').disabled)),'Cleo eingesetzt, startklar');
  await asUser(C); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(!!(await pg.$('#lobBody .lpseat.me')),'Cleo sieht sich am Tisch');
  ok((await lob()).includes('Abend · 1 Spiel'),'Cleo sieht die Abend-Tabelle');
  await asUser(B); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(!!(await pg.$('#lobBody .lpchip.me')),'Basti sitzt auf der Bank');
  await pg.click('#lobGone'); await pg.waitForTimeout(300); await dlgBtn('Ich bin weg'); await pg.waitForTimeout(700);
  ok(await vis('play'),'Basti ist gegangen');
  ok(!(await pg.$('#pResume')),'Basti hat keine offene Lobby mehr');

  console.log('== Ohne Host: Dani zählt und schließt ==');
  await asUser(D); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(!!(await pg.$('#lobStart'))&&!(await pg.$('#lobClose'))&&!!(await pg.$('#lobCode')),'Dani kann starten und den Code zeigen – schließen nicht, solange andere da sind');
  await pg.evaluate(()=>document.querySelector('#lobClaim').click()); await pg.waitForTimeout(800);
  ok(await DB(()=>{const l=__fake.DB.lobbies[0];return __fake.DB.players.find(p=>p.id===l.host_id).nickname})==='Dani','„Ich zähle“: Dani zählt');
  await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); await pg.click('#lobClose'); await pg.waitForTimeout(300);
  ok((await txt('.dlg')).includes('Abend-Statistik bleiben'),'Warnung vor dem Schließen');
  await dlgBtn('Lobby schließen'); await pg.waitForTimeout(800);
  ok(await vis('play'),'Lobby geschlossen');
  ok(await DB(()=>__fake.DB.lobbies[0].state)==='closed','Lobby ist zu');
  await asUser(E); await join(c2); ok(!(await vis('lobby')),'Code nach dem Schließen ungültig');

  ok(errs.length===0,'Keine Fehler'+(errs.length?': '+errs.join(' / '):''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
