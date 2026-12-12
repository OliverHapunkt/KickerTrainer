/* Browsertest: Herausfordern (v3.59) – Schlange, Platz ergänzen, Einblendung beim Zählen, Duell, Nicht da, Los durch Mitspieler. */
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
  await new Promise(r=>srv.listen(8191,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ window.__noNet=false;
    Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get(){return !window.__noNet}}) });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  let cur=null;
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktNoAutoDev','1') }catch(e){} });
  const asUser=async(uid)=>{
    cur=uid;
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8191/',{waitUntil:'networkidle'});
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

  const F='66666666-0000-4000-8000-000000000006';
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")').catch(()=>{}); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  const c=await code();
  for(const [u,n] of [[B,'Basti'],[C,'Cleo'],[D,'Dani']]){ await asUser(u); await setNick(n); await join(c) }
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(!(await pg.$('.hfcard')),'Vor dem ersten Spiel ohne Schlange keine Herausforderer-Karte'+(await pg.$('.hfcard')?': '+(await pg.textContent('.hfcard')).slice(0,80)+' / '+await pg.evaluate(()=>JSON.stringify({st:L.state,g:L.lobby.games.length})):''));
  const team=t=>DB(t=>{const m=__fake.DB.matches.slice(-1)[0];return __fake.DB.match_players.filter(x=>x.match_id===m.id&&x.team===t).map(x=>__fake.DB.players.find(p=>p.id===x.player_id).nickname).sort().join('+')},t);
  const t1=await team(1), t2=await team(2);
  await pg.click('#lobStart'); await pg.waitForTimeout(1200);
  ok(await vis('match'),'Spiel 1 läuft, Host zählt');
  const lobId=await DB(()=>__fake.DB.lobbies.slice(-1)[0].id);
  for(const [u,n] of [[E,'Emil'],[F,'Fred']]){ await asUser(u); await setNick(n); await join(c) }
  // Emil auf der Bank: Herausfordern
  await asUser(E); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1000);
  ok(await pg.$('#qGo'),'Bank sieht „⚔ Herausfordern“');
  // v3.81: Bank sieht den Torverlauf live (je Satz, Dominanzlinie)
  await DB(()=>{ const m=__fake.DB.matches.slice(-1)[0], ps=__fake.DB.match_players.filter(x=>x.match_id===m.id); const t0=Date.now()-60000;
    [1,2,1].forEach((tm,i)=>__fake.DB.goals.push({match_id:m.id,set_no:1,seq:i+1,team:tm,scorer_id:ps.find(x=>x.team===tm).player_id,scorer_position:null,own_goal:false,t:new Date(t0+i*15000).toISOString()}));
    __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(1500);
  ok(!!(await pg.$('#lobBody svg.tline'))&&(await lob()).includes('Torverlauf'),'Bank sieht den Torverlauf live mit Dominanzlinie');
  await DB(()=>{ const m=__fake.DB.matches.slice(-1)[0]; __fake.DB.goals=__fake.DB.goals.filter(g=>g.match_id!==m.id); __fake.persist() });
  await pg.evaluate(()=>{ const b=document.querySelector('#qGo'); window.__qc=0; b.click(); window.__qb=b.classList.contains('qbusy')&&b.disabled; b.click(); b.click() });
  ok(await pg.evaluate(()=>window.__qb),'Sofortiges Feedback: Knopf gesperrt und „busy“ direkt nach dem Tipp');
  await pg.waitForTimeout(700);
  ok(!/ging nicht|schon weg|nicht/i.test(await pg.evaluate(()=>(document.querySelector('.toast')||{}).textContent||'')),'Mehrfach-Tipp: keine Fehlermeldung');
  ok(await pg.evaluate(()=>L.lobby.queue.filter(e=>e.players.some(p=>p.id===PL.me.id)).length)===1,'Mehrfach-Tipp: genau ein Eintrag in der Schlange');
  ok(/Du bist 1\./.test(await lob())&&/wartet auf Partner/.test(await lob()),'Emil steht als 1. in der Schlange, wartet auf Partner');
  // Fred ergänzt über „＋ Platz frei“
  await asUser(F); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1000);
  ok(await pg.$('[data-qjoin]'),'Fred sieht „＋ Platz frei“ bei Emil');
  await pg.click('[data-qjoin]'); await pg.waitForTimeout(700);
  ok(/Emil/.test(await lob())&&/Fred/.test(await lob())&&!(await pg.$('[data-qjoin]')),'Team Emil + Fred vollständig');
  // Host am Zählbildschirm: neue Herausforderung wird eingeblendet
  await asUser(H); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1200);
  ok(await vis('match'),'Host wieder im Zählbildschirm');
  await asOther(C,'queue_join',{p_lobby:lobId}).catch(()=>{});
  ok(/spielst gerade/.test(await asOther(C,'queue_join',{p_lobby:lobId})),'Wer spielt, fordert nicht heraus');
  // zweites Team (Gast des Hosts geht nicht ohne Gast; nimm neues Konto)
  const G='77777777-0000-4000-8000-000000000007';
  await DB(([g,lid])=>{ __fake.DB.players.push({id:'pg',user_id:g,nickname:'Gina',kind:'account'}); __fake.DB.lobby_members.push({lobby_id:lid,player_id:'pg',left_at:null,banned:false,joined_at:Date.now()}); __fake.persist() },[G,lobId]);
  await asOther(G,'queue_join',{p_lobby:lobId});
  ok(!(await pg.$('#qBanner.on')),'Einzelner Herausforderer wird noch nicht eingeblendet');
  const gEntry=await DB(()=>__fake.DB.lobby_queue.slice(-1)[0].id);
  await DB(([lid,ge])=>{ __fake.DB.players.push({id:'ph',user_id:'88888888-0000-4000-8000-000000000008',nickname:'Hugo',kind:'account'}); __fake.DB.lobby_members.push({lobby_id:lid,player_id:'ph',left_at:null,banned:false,joined_at:Date.now()}); __fake.persist() },[lobId,gEntry]);
  await asOther('88888888-0000-4000-8000-000000000008','queue_join',{p_lobby:lobId,p_entry:gEntry});
  await pg.waitForTimeout(3800);
  ok(/Gina \+ Hugo/.test(await pg.evaluate(()=>{const b=document.querySelector('#qBanner.on');return b?b.textContent:''}))&&/fordern heraus/.test(await pg.evaluate(()=>(document.querySelector('#qBanner')||{}).textContent||'')),'Zählbildschirm blendet „⚔ Gina + Hugo fordern heraus“ ein');
  // Spiel 1 endet: Team 1 gewinnt
  await DB(()=>{ const m=__fake.DB.matches.slice(-1)[0], s=__fake.DB.match_sets.find(x=>x.match_id===m.id&&x.set_no===1);
    s.score1=5; s.score2=2; s.winner_team=1; m.state='finished'; m.finished_at=new Date().toISOString(); __fake.persist() });
  // Emil (Herausforderer) sieht das Duell
  await asUser(E); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1200);
  await pg.evaluate(()=>{ if(typeof pLobbyPoll==='function') pLobbyPoll(0) }); await pg.waitForTimeout(1200);
  const duel=await pg.evaluate(()=>(document.querySelector('.hfduel')||{}).textContent||'');
  ok(/VS/.test(duel)&&/Emil \+ Fred/.test(duel),'Duell-Karte: Sieger gegen Emil + Fred ('+duel.slice(0,90)+')');
  ok(t1.split('+').every(n=>duel.includes(n)),'Am Tisch bleiben die Sieger ('+t1+')');
  ok(/Antreten in \d:\d\d/.test(duel),'Countdown 3 Minuten läuft');
  ok(await pg.$('#qStart')&&!(await pg.$('#qSkip')),'Herausforderer hat „Los!“, Überspringen erst nach 3 Minuten');
  ok(await pg.evaluate(()=>!!document.querySelector('.hfduel.hfanim')),'Duell erscheint mit Animation');
  if(process.env.SHOT){ await pg.waitForTimeout(1200); await pg.evaluate(()=>scrollTo(0,0)); await pg.screenshot({path:'/tmp/hs/hf_duel.png'}) }
  // Verlierer Cleo: Bank, fordert neu heraus; Dani ergänzt
  const loser=t2.split('+')[0], loserId=await pid(loser), loser2Id=await pid(t2.split('+')[1]);
  const lu=await DB(i=>__fake.DB.players.find(p=>p.id===i).user_id,loserId);
  await asUser(lu); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1200);
  ok(!(await pg.$('#qStart'))&&/Los geht es/.test(await lob()),'Bank sieht kein „Los!“, nur den Hinweis');
  await pg.click('#qGo'); await pg.waitForTimeout(700);
  ok(/Du bist 3\./.test(await lob()),'Verlierer fordert neu heraus: 3. in der Schlange');
  if(process.env.SHOT){ await pg.waitForTimeout(400); const el=await pg.$('.hfcard'); await el.scrollIntoViewIfNeeded(); await el.screenshot({path:'/tmp/hs/hf_queue.png'}) }
  const lu2=await DB(i=>__fake.DB.players.find(p=>p.id===i).user_id,loser2Id);
  const cEntry=await DB(()=>__fake.DB.lobby_queue.slice(-1)[0].id);
  await asOther(lu2,'queue_join',{p_lobby:lobId,p_entry:cEntry});
  // 3 Minuten um: jemand von der Bank überspringt Emil + Fred
  await DB(()=>{ const l=__fake.DB.lobbies.slice(-1)[0]; l.q_since=Date.now()-200000; __fake.persist() });
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(1200);
  ok(await pg.$('#qSkip'),'Nach 3 Minuten: „Nicht da – nächstes Team“');
  await pg.click('#qSkip'); await pg.waitForTimeout(1200);
  const duel2=await pg.evaluate(()=>(document.querySelector('.hfduel')||{}).textContent||'');
  ok(/Gina \+ Hugo/.test(duel2),'Nächstes Team (Gina + Hugo) ist dran');
  ok(/nicht da/.test(await lob()),'Emil + Fred als „nicht da“ markiert');
  // Sieger: Platz machen (zwei vollständige Teams warten: Gina+Hugo, Verlierer)
  const wu=await DB(i=>__fake.DB.players.find(p=>p.id===i).user_id, await pid(t1.split('+').find(n=>n!=='Olli')||'Basti'));
  await asUser(wu); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1200);
  ok(await pg.$('#qYield'),'Sieger sieht „Platz machen“');
  await pg.click('#qYield'); await pg.waitForTimeout(300); await dlgBtn('Platz machen'); await pg.waitForTimeout(1200);
  const duel3=await pg.evaluate(()=>(document.querySelector('.hfduel')||{}).textContent||'');
  ok(/Gina \+ Hugo/.test(duel3)&&duel3.includes(loser),'Nach Platz machen: Gina + Hugo gegen die Verlierer');
  // Los durch einen Mitspieler (nicht Host)
  await asUser(lu); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1200);
  ok(await pg.$('#qStart'),'Spieler im Duell hat „Los!“');
  await pg.click('#qStart'); await pg.waitForTimeout(1500);
  ok(await DB(()=>__fake.DB.matches.slice(-1)[0].state)==='running','Spiel läuft, gestartet von einem Mitspieler');
  ok(await DB(()=>__fake.DB.lobby_queue.length)===1,'Nur Emil + Fred bleiben in der Schlange');
  ok(!errs.length, 'Keine Fehler in der Konsole'+(errs.length?': '+errs.slice(0,3).join(' / '):''));
  await br.close(); srv.close();
  console.log(fails?fails+' FAIL':'alle PASS'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
