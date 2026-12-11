/* Browsertest: „Spiel starten“ (v3.47) – Spiel-Reiter nur mit „Spiel starten“/„Spiel beitreten“, Lobby mit Standard-
   Einstellungen, zuletzt benutzte Einstellungen, Gruppe in der Lobby, ohne Netz das alte Formular nur mit Gästen. */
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
  await new Promise(r=>srv.listen(8157,'127.0.0.1',r));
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
      localStorage.setItem('__fakeuid', u); localStorage.setItem('__newstart','1');
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8157/',{waitUntil:'networkidle'});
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
  const code=async()=>(await txt('#lobCode b')).trim();

  await asUser(H); await setNick('Olli');
  // Neue Nutzer: Standard-Einstellungen; keine alten Felder mehr
  await pg.evaluate(()=>{ PL.cfg = PL0().cfg; savePL(); renderPlayHome() }); await pg.waitForTimeout(300);
  const t0=await pg.textContent('#playBody');
  ok(await pg.$('#pLobby')&&await pg.$('#pJoinBtn'),'Zwei Knöpfe: Spiel starten, Spiel beitreten');
  ok(!(await pg.$('#pcMode'))&&!(await pg.$('#pLineup'))&&!(await pg.$('#pcInvite')),'Kein Formular mehr (Modus, Aufstellung, Einladen)');
  ok(/Spiel starten/.test(t0)&&/Spiel beitreten/.test(t0),'Beschriftungen');
  ok(/Einzel · bis 5 · 1 Satz · 2 Tore Vorsprung \(max 8\) · locker/.test(t0),'Standard: Einzel bis 5, ein Satz, +2 (max 8), locker: '+(t0.match(/zuletzt: [^.]*/)||[''])[0]);
  await pg.screenshot({path:'/tmp/start_page.png'});
  await pg.click('#pLobby'); await pg.click('[data-st="free"]'); await pg.waitForTimeout(1000);
  ok(await vis('lobby'),'Spiel starten → Lobby');
  const m1=await DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return {mode:m.mode,gps:m.goals_per_set,stw:m.sets_to_win,cat:m.category,wb:m.win_by,cap:m.goal_cap}});
  ok(m1.mode==='single'&&m1.gps===5&&m1.stw===1&&m1.cat==='casual'&&m1.wb===2&&m1.cap===8,'Lobby mit Standard: '+JSON.stringify(m1));
  ok(/\d{6}/.test(await code()),'Code zum Einladen da');
  ok(await pg.$('#lobBody .lpseat.free'),'Freie Plätze als Platz am Tisch sichtbar');
  // Einstellungen in der Lobby ändern → werden gemerkt
  await pg.click('#lobSet'); await pg.waitForTimeout(300); await pg.click('.dlg [data-s="rules"]'); await pg.waitForTimeout(400);
  await pg.click('.dlg [data-f="mode"] .chip:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('.dlg [data-f="cat"] .chip:has-text("Wertung")'); await pg.waitForTimeout(150);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  ok(await pg.evaluate(()=>PL.cfg.mode==='double'&&PL.cfg.cat==='ranked'),'Zuletzt benutzt: Doppel, Wertung gemerkt');
  // Gruppe in der Lobby
  await DB(()=>{});
  await pg.evaluate(async()=>{const sb=await sbInit();await sb.rpc('create_group',{p_name:'Stammtisch'});await grLoadList()});
  await pg.evaluate(()=>pOpenLobby(__fake.DB.matches.filter(m=>m.state==='lobby').slice(-1)[0].id)); await pg.waitForTimeout(900);
  ok(await pg.$('#lobSet'),'Gruppe in der Lobby wählbar (über Einstellungen)');
  await pg.click('#lobSet'); await pg.waitForTimeout(300); await pg.click('.dlg [data-s="grp"]'); await pg.waitForTimeout(300);
  await pg.click('.dlg [data-g]:has-text("Stammtisch")'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  ok(/Stammtisch/.test((await lob()).replace(/\s+/g,' '))&&await DB(()=>!!__fake.DB.lobbies.slice(-1)[0].group_id),'Gruppe gesetzt und angezeigt');
  ok(await pg.evaluate(()=>!!PL.cfg.group),'Gruppe gemerkt');
  // Lobby schließen, Startseite zeigt die neuen Einstellungen
  await pg.evaluate(()=>{ const id=L.lobby.id; pLobbyStop&&pLobbyStop(); L=null; return sbInit().then(sb=>sb.rpc('lobby_close',{p_lobby:id})) });
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(900);
  ok(/zuletzt: Doppel/.test(await pg.textContent('#playBody'))&&/Wertung/.test(await pg.textContent('#playBody')),'Startseite: zuletzt Doppel · Wertung');
  await pg.click('#pLobby'); await pg.click('[data-st="free"]'); await pg.waitForTimeout(1000);
  ok(await DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return m.mode==='double'&&m.category==='ranked'}),'Nächstes „Spiel starten“: Doppel, Wertung');
  await pg.evaluate(()=>{ const id=L.lobby.id; pLobbyStop&&pLobbyStop(); L=null; return sbInit().then(sb=>sb.rpc('lobby_close',{p_lobby:id})) });
  // Ohne Netz: altes Formular nur mit Gästen
  await pg.evaluate(()=>{ window.__noNet=true; window.dispatchEvent(new Event('offline')); go('play') }); await pg.waitForTimeout(600);
  const t1=await pg.textContent('#playBody');
  ok(/Ohne Netz/.test(t1)&&await pg.$('#pLineup')&&!(await pg.$('#pcInvite'))&&!(await pg.$('#pLobby')),'Ohne Netz: Spiel nur mit Gästen, kein Einladen');
  await pg.evaluate(()=>{ window.__noNet=false; window.dispatchEvent(new Event('online')) }); await pg.waitForTimeout(600);
  ok(await pg.$('#pLobby')&&!(await pg.$('#pLineup')),'Wieder online: zurück zu den zwei Knöpfen');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
