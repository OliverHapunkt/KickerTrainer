/* Browsertest: Spiel-Startseite baut ruhig auf (v3.60.2) – Tisch-Grafik, selbst einsteigen, Sturm/Abwehr tauschen, Sperre, Profil per Tippen, Code-Pille, Mehr. */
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
  await new Promise(r=>srv.listen(8199,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8199/',{waitUntil:'networkidle'});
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



  await asUser(H); await setNick('Olli');
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Lobby offen');
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__newstart','1') }catch(e){} });   // echte Startseite (nicht das Test-Formular)
  // Neu laden mit Bildaufzeichnung: pro Frame merken, was auf der Spiel-Seite zu sehen ist
  await pg.addInitScript(()=>{ window.__fr=[]; const t0=performance.now();
    const f=()=>{ const b=document.querySelector('#playBody'); if(b){ const q=s=>document.querySelector(s);
      const vis=e=>!!e&&!e.classList.contains('hidden')&&e.offsetHeight>0;
      window.__fr.push({t:Math.round(performance.now()-t0),op:getComputedStyle(b).opacity,lobbyBtn:vis(q('#pLobby')),resume:!!q('#pResume'),len:b.innerHTML.length}) }
      requestAnimationFrame(f) }; requestAnimationFrame(f) });
  await pg.goto('http://127.0.0.1:8199/',{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  const fr=await pg.evaluate(()=>window.__fr);
  const shown=fr.filter(x=>+x.op>0.05&&x.len>0); if(process.env.DBG) console.log(JSON.stringify(fr.filter(x=>!x.resume).slice(0,12)));
  ok(shown.length>3,'Spiel-Seite wurde sichtbar ('+shown.length+' Frames)');
  ok(shown.every(x=>x.resume),'Sobald sichtbar, steht die Lobby-Karte schon da');
  ok(shown.every(x=>!x.lobbyBtn),'„Spiel starten“ blitzt nie auf, während man in einer Lobby ist');
  // Nochmal aufbauen: Karte bleibt durchgehend stehen
  await pg.evaluate(()=>{ window.__fr=[] }); await pg.evaluate(()=>renderPlayHome()); await pg.waitForTimeout(800);
  const fr2=await pg.evaluate(()=>window.__fr);
  ok(fr2.length>3&&fr2.every(x=>x.resume&&!x.lobbyBtn&&+x.op>0.9),'Erneuter Aufbau: Lobby-Karte immer da, nichts blinkt ('+fr2.length+' Frames)');
  ok(!errs.length,'Keine Fehler in der Konsole'+(errs.length?': '+errs.slice(0,3).join(' / '):''));
  await br.close(); srv.close();
  console.log(fails?fails+' FAIL':'alle PASS'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
