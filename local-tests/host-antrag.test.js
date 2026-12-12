/* Browsertest: „Ich zähle“ statt Host-Antrag (v3.66, vorher v3.34) und Lobby-Regeln.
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
  await new Promise(r=>srv.listen(8146,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8146/',{waitUntil:'networkidle'});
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
  const lobHost=()=>DB(()=>{const l=__fake.DB.lobbies[0];return __fake.DB.players.find(p=>p.id===l.host_id).nickname});

  console.log('== Aufbau ==');
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")'); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  const code=(await txt('#lobCode b')).trim();
  await asUser(B); await setNick('Basti'); await join(code);
  await asUser(C); await setNick('Cleo'); await join(code);

  console.log('== „Ich zähle“: sofort, ohne Antrag (v3.66) ==');
  ok(await pg.$('#lobClaim')!==null&&(await txt('#lobClaim')).includes('Jetzt zählt Olli'),'Cleo sieht „Ich zähle“ (jetzt zählt Olli)');
  await pg.evaluate(()=>document.querySelector('#lobClaim').click()); await pg.waitForTimeout(800);
  ok((await lobHost())==='Cleo'&&(await toasts()).includes('Du zählst jetzt'),'Cleo zählt sofort');
  ok(!(await lob()).includes('Antrag'),'Kein Antrag, keine Frist');
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(!(await lob()).includes('Host'),'Lobby nennt keinen Host mehr');
  ok(await pg.$('#lobStart')!==null,'Olli kann trotzdem starten und einstellen');
  await pg.evaluate(()=>document.querySelector('#lobClaim').click()); await pg.waitForTimeout(800);
  ok((await lobHost())==='Olli','Olli zählt wieder');

  console.log('== Hinweis bei Regeländerung ==');
  const rmid=await DB(()=>__fake.DB.matches.slice(-1)[0].id);
  await asOther(B,'update_match_rules',{p_match:rmid,p_mode:null,p_detail:null,p_gps:5,p_stw:null,p_win_by:null,p_scope:null,p_cap:null,p_draw_at:null,p_category:null,p_clear_cap:false,p_clear_draw:false});
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(900);
  ok((await txt('.lpnote')).includes('Basti')&&(await txt('.lpnote')).includes('5 Tore je Satz'),'Olli sieht: Basti hat geändert – 5 Tore je Satz');
  await pg.click('#lobNoteOk'); await pg.waitForTimeout(300);
  ok(!(await pg.$('.lpnote')),'OK blendet den Hinweis aus');
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(700);
  ok(!(await pg.$('.lpnote')),'… und er kommt nicht wieder');

  console.log('== Mitten im Spiel übernimmt Basti ==');
  await pg.click('#lobStart'); await pg.waitForTimeout(900);
  ok(await vis('match'),'Spiel läuft, Olli zählt');
  await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(600);
  await asOther(B,'lobby_claim',{p_lobby:await DB(()=>__fake.DB.lobbies[0].id)});
  await pg.evaluate(()=>pHostPoll(0)); await pg.waitForTimeout(1200);
  ok((await lobHost())==='Basti','Basti zählt sofort');
  ok(await vis('lobby')&&(await toasts()).includes('Basti zählt jetzt'),'Olli landet in der Lobby mit Hinweis');
  await pg.evaluate(()=>{const d=document.querySelector('.lpmore'); if(d) d.open=true}); await pg.waitForTimeout(150);
  await pg.click('#lobClaim'); await pg.waitForTimeout(300);
  ok((await txt('.dlg .dtitle')).includes('Zählen übernehmen?'),'Im laufenden Spiel: Rückfrage vor „Ich zähle“');
  await dlgBtn('Ich zähle'); await pg.waitForTimeout(800);
  ok((await lobHost())==='Olli','v3.79: Olli übernimmt sofort (kein 2-Minuten-Sperre mehr, die Rückfrage genügt)');
  await asUser(B); await pg.click('#pResume'); await pg.waitForTimeout(1200);
  ok(await vis('mine'),'Basti zählt jetzt wieder nur sich (Olli zählt für alle)');
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(1200);
  ok(await vis('match'),'Olli zählt weiter für alle');
  ok((await txt('#mScore')).replace(/\s/g,'').includes('1:0')||(await txt('#mScore')).replace(/\s/g,'').includes('0:1'),'Stand ist übernommen (1 Tor)');
  for(let i=0;i<4;i++){ await pg.click('#mArea .ptile >> nth=0'); await pg.waitForTimeout(250) }
  await pg.waitForTimeout(900);

  console.log('== Host geht, Letzter geht ==');
  await pg.click('#msumNext'); await pg.waitForTimeout(900);
  await pg.click('#lobGone'); await pg.waitForTimeout(300);
  ok((await txt('.dlg')).includes('Das Zählen geht'),'Hinweis: Zählen geht weiter');
  await dlgBtn('Ich bin weg'); await pg.waitForTimeout(800);
  ok((await lobHost())!=='Olli'&&(await lobHost())!=='niemand','Zählen geht an den, der am längsten da ist: '+await lobHost());
  for(const u of [B,C,D,E,H]) await asOther(u,'lobby_remove',{p_lobby:await DB(()=>__fake.DB.lobbies[0].id)}).catch(()=>{});
  ok(await DB(()=>__fake.DB.lobbies[0].state)==='closed','Letzter weg: Lobby zu');

  console.log('== Eine Lobby pro Person ==');
  await asUser(H); await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  const code2=(await txt('#lobCode b')).trim();
  await asUser(C); await join(code2);
  await asUser(H); await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(1200);
  ok(await pg.evaluate(()=>{const b=document.querySelector('#pLobby');return !b||b.classList.contains('hidden')}),'Oberfläche: kein „Lobby öffnen“, solange ich in einer bin');
  // Server bleibt die Sicherung: zweite Lobby direkt anlegen → alte wird verlassen
  await pg.evaluate(async()=>{ const sb=await sbInit(); await sb.rpc('create_lobby',{p_mode:'single',p_detail:'full',p_goals_per_set:3,p_sets_to_win:1,p_group_id:null,p_category:'casual',p_rules:{}}) }); await pg.waitForTimeout(500);
  ok(await DB(()=>__fake.DB.lobbies.filter(l=>l.state==='open'&&__fake.DB.lobby_members.some(m=>m.lobby_id===l.id&&!m.left_at&&m.player_id===__fake.DB.players.find(p=>p.nickname==='Olli').id)).length)===1,'Olli ist nur in einer Lobby');
  ok(await DB(()=>{const l=__fake.DB.lobbies[1];return __fake.DB.players.find(p=>p.id===l.host_id).nickname})==='Cleo','Alte Lobby: Cleo übernimmt');

  ok(errs.length===0,'Keine Fehler'+(errs.length?': '+errs.join(' / '):''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
