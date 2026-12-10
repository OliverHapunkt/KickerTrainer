/* Browsertest: Lobby neu (v3.60) – Tisch-Grafik, selbst einsteigen, Sturm/Abwehr tauschen, Sperre, Profil per Tippen, Code-Pille, Mehr. */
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
  await new Promise(r=>srv.listen(8193,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8193/',{waitUntil:'networkidle'});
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
  const DB=(f,a)=>pg.evaluate(f,a);
  const pid=n=>pg.evaluate(n=>__fake.DB.players.find(p=>p.nickname===n).id, n);
  const mid=()=>DB(()=>__fake.DB.matches.slice(-1)[0].id);
  const miScore=()=>pg.$$eval('#miScore .miteam b',b=>b.map(x=>x.textContent).join(':'));
  const goals=()=>DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return __fake.DB.goals.filter(g=>g.match_id===m.id)});


  const dlgBtn=t=>pg.click('.dlg .dbtns button:has-text("'+t+'")');
  const lob=()=>txt('#lobBody');
  const code=async()=>(await txt('#lobCode b')).trim();

  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('#pcDetail button:has-text("Erweitert")').catch(()=>{}); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  ok(/Freie Lobby/.test(await lob()),'Kopfzeile: „Freie Lobby“');
  ok(!(await pg.$('#lobBody .codecard'))&&!!(await pg.$('#lobInvite')),'Wenige da: keine große Code-Karte, nur schlanke Einladungszeile');
  ok(!!(await pg.$('#lobCode')),'Code-Pille oben');
  const c=await code();
  const seats=()=>pg.$$eval('#lobBody .lpteam',ts=>ts.map(t=>[...t.querySelectorAll('.lpseat')].map(s=>(s.querySelector('.lpnm').textContent.replace(/\s*Host$/,''))+'/'+s.querySelector('.lppos').textContent).join(' ')));
  ok((await seats()).every(t=>/\/Abwehr .*\/Sturm$/.test(t)),'Abwehr links, Sturm rechts: '+(await seats()).join(' | '));
  ok(!(await pg.isVisible('#lobClose')),'„Mehr“ ist zu: Lobby schließen versteckt');
  await pg.click('.lpmore summary'); await pg.waitForTimeout(200);
  ok(await pg.isVisible('#lobClose')&&await pg.isVisible('#lobLock'),'„Mehr“ aufgeklappt: Schließen, Sperren');
  // Basti tritt bei und setzt sich selbst
  await asUser(B); await setNick('Basti'); await join(c);
  const free1=await pg.$$('#lobBody .lpseat.free');
  ok(free1.length>=1,'Freie Plätze für Basti');
  const bSeat=await pg.$('#lobBody .lpseat.me');
  if(bSeat){ await pg.evaluate(()=>{ const m=__fake.DB.matches.slice(-1)[0]; const me=__fake.DB.players.find(p=>p.nickname==='Basti').id; __fake.DB.match_players=__fake.DB.match_players.filter(x=>!(x.match_id===m.id&&x.player_id===me)); __fake.persist() }); await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(800) }
  ok(!!(await pg.$('#lobBody .lpchip.me')),'Basti auf der Bank');
  ok(/Tippe auf einen freien Platz/.test(await lob()),'Hinweis: freien Platz antippen');
  await pg.click('#lobBody .lpt2 .lpseat.free[data-sp="off"]'); await pg.waitForTimeout(800);
  ok(await DB(()=>{const m=__fake.DB.matches.slice(-1)[0],me=__fake.DB.players.find(p=>p.nickname==='Basti').id;const x=__fake.DB.match_players.find(y=>y.match_id===m.id&&y.player_id===me);return x&&x.team===2&&x.position==='off'}),'Basti sitzt selbst: Team 2, Sturm');
  ok(!!(await pg.$('#lobBody .lpt2 .lpseat.me[data-sp="off"]')),'… rechts angezeigt');
  // Cleo kommt, setzt sich in Team 2 Abwehr; Basti tauscht
  await asUser(C); await setNick('Cleo'); await join(c);
  if(await pg.$('#lobBody .lpseat.me')){} else { await pg.click('#lobBody .lpt2 .lpseat.free'); await pg.waitForTimeout(800) }
  await asUser(B); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(900);
  const before=await seats();
  await pg.click('#lobBody .lpseat.me'); await pg.waitForTimeout(800);
  ok(!!(await pg.$('#lobBody .lpseat.me[data-sp="def"]')),'Tippen auf sich: Basti jetzt Abwehr (links) – vorher '+before[1]);
  // Profil per Tippen auf andere: Dialog, Lobby bleibt offen
  await DB(()=>{ __fake.DB.ratings.push({player_id:__fake.DB.players.find(p=>p.nickname==='Olli').id,kind:'double',rating:1080,games:3,wins:2,draws:0}); __fake.persist() });
  await pg.click('#lobBody .lpseat[data-pid]:not(.me) >> nth=0'); await pg.waitForTimeout(700);
  ok(!!(await pg.$('.dlg .dtitle')),'Profil-Karte öffnet sich als Fenster');
  ok(await vis('lobby'),'… die Lobby bleibt dahinter');
  await pg.keyboard.press('Escape').catch(()=>{}); await pg.click('.dlg .dbtns [data-i]:last-child').catch(()=>{}); await pg.waitForTimeout(300);
  // Host sperrt
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  await pg.click('.lpmore summary'); await pg.waitForTimeout(150);
  await pg.click('#lobLock'); await pg.waitForTimeout(700);
  ok(/Host verteilt/.test(await lob()),'Gesperrt: Kopfzeile zeigt „Host verteilt“');
  await asUser(D); await setNick('Dani'); await join(c);
  if(await pg.$('#lobBody .lpseat.me')) await DB(()=>{ const m=__fake.DB.matches.slice(-1)[0]; const me=__fake.DB.players.find(p=>p.nickname==='Dani').id; __fake.DB.match_players=__fake.DB.match_players.filter(x=>!(x.match_id===m.id&&x.player_id===me)); __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(800);
  ok(!!(await pg.$('#lobBody .lpseat.free.lock')),'Freier Platz zeigt Schloss');
  await pg.click('#lobBody .lpseat.free'); await pg.waitForTimeout(500);
  ok(/Host verteilt/.test(await toasts()),'Dani darf nicht selbst: „Der Host verteilt die Plätze“');
  // Host setzt Dani über das Fenster ein
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  await pg.click('#lobBody .lpseat.free'); await pg.waitForTimeout(400);
  ok(/Dani/.test(await pg.textContent('.dlg')),'Host-Fenster am freien Platz listet die Bank');
  await pg.click('.dlg [data-pid]:has-text("Dani")'); await pg.waitForTimeout(900);
  ok(await DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return __fake.DB.match_players.filter(x=>x.match_id===m.id).length})===4,'Vier am Tisch');
  ok(/Los!/.test(await txt('#lobStart')),'Host: „Los!“');
  ok(!(await pg.$('#lobBody .codecard')),'Vier da: großer Code weg, Pille bleibt');
  await pg.click('#lobCode'); await pg.waitForTimeout(300);
  ok((await pg.textContent('.dlg')).includes(c)&&!!(await pg.$('.dlg .qrbig svg')),'Code-Pille: gleich QR-Code, darunter der Code zum Eintippen');
  ok(/scannen/.test(await pg.textContent('.dlg .dmsg')),'… und die Erklärung darunter');
  await pg.click('.dlg .dbtns button:has-text("Schließen")'); await pg.waitForTimeout(200);
  // v3.60.2: Pillen antippbar, Ladebalken beim Host-Antrag
  const cat0=await DB(()=>__fake.DB.matches.filter(x=>x.state==='lobby').pop().category||__fake.DB.matches.filter(x=>x.state==='lobby').pop().cat);
  await pg.click('#lpCat'); await pg.waitForTimeout(700);
  const cat1=await DB(()=>__fake.DB.matches.filter(x=>x.state==='lobby').pop().category||__fake.DB.matches.filter(x=>x.state==='lobby').pop().cat);
  ok(cat0!==cat1,'Art-Pille schaltet Locker/Wertung um ('+cat0+' → '+cat1+')');
  ok(/Gewertet|Locker/.test(await pg.textContent('#lpCat')),'Art-Pille zeigt die neue Art');
  await pg.click('#lpRules'); await pg.waitForTimeout(400);
  ok(/Regeln ändern/.test(await pg.textContent('.dlg')),'Regel-Pille öffnet die Regeln');
  await pg.click('.dlg .dbtns button:has-text("Abbrechen")'); await pg.waitForTimeout(200);
  await DB(()=>{ const D=__fake.DB, m=D.matches.filter(x=>x.state==='lobby').pop(), l=D.lobbies.find(x=>x.id===m.lobby_id);
    l.claim_by=D.players.find(p=>p.nickname==='Basti').id; l.claim_at=Date.now()-20000; __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(800);
  const bar=await pg.$eval('#lobBody .clbar i',e=>({s:e.style.getPropertyValue('--s'),d:e.style.animationDuration}));
  ok(Math.abs(parseFloat(bar.s)-0.667)<0.05&&parseInt(bar.d)>=38&&parseInt(bar.d)<=41,'Host-Antrag: Ladebalken mit Restzeit ('+bar.s+', '+bar.d+')');
  await DB(()=>{ const D=__fake.DB, m=D.matches.filter(x=>x.state==='lobby').pop(), l=D.lobbies.find(x=>x.id===m.lobby_id); l.claim_by=null; l.claim_at=null; __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(500);
  // Gast gekennzeichnet; Bank-Knopf sichtbar ohne Menü
  ok(!!(await pg.$('#lobSitOut'))&&await pg.isVisible('#lobSitOut'),'Host sieht „Auf die Bank“ direkt am Tisch');
  // Abbruch eines laufenden Spiels: Lobby bleibt (Fehler 09.12.)
  await pg.click('#lobStart'); await pg.waitForTimeout(1200);
  const runId=await mid();
  ok(await DB(()=>__fake.DB.matches.slice(-1)[0].state)==='running','Spiel läuft');
  ok(/ok/.test(await asOther(H,'host_end',{p_match:runId,p_kind:'cancel'})),'Host bricht ab');
  await asUser(H); await pg.waitForTimeout(400);
  ok(!!(await pg.$('#pResume')),'Nach dem Abbruch: „Zur Lobby“ ist da');
  await pg.click('#pResume'); await pg.waitForTimeout(1000);
  ok(await vis('lobby')&&(await pg.$$('#lobBody .lpseat[data-pid]')).length===4,'Lobby offen, gleiche vier am Tisch');
  // Gast-Kennzeichen
  await DB(()=>{ const D=__fake.DB, m=D.matches.filter(x=>x.state==='lobby').pop(), g={id:'gx',nickname:'Test2',kind:'guest',owner_id:D.players.find(p=>p.nickname==='Olli').id};
    D.players.push(g); D.lobby_members.push({lobby_id:m.lobby_id,player_id:'gx',left_at:null,banned:false,joined_at:Date.now()}); __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(800);
  ok(/Test2\s*Gast/.test(await pg.textContent('#lobBody .lpchip.guest')),'Gast auf der Bank: „Gast“ am Namen');
  if(process.env.SHOT){ await pg.setViewportSize({width:390,height:844}); await pg.waitForTimeout(300); await pg.screenshot({path:'/tmp/hs/lpneu_host.png',fullPage:true}) }
  ok(!errs.length, 'Keine Fehler in der Konsole'+(errs.length?': '+errs.slice(0,3).join(' / '):''));
  await br.close(); srv.close();
  console.log(fails?fails+' FAIL':'alle PASS'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
