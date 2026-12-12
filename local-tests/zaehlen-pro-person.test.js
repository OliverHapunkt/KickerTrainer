/* Browsertest v3.79: Zählen pro Person – Name auf dem Knopf, Umschalter „Nur ich | Alle zählen“, Sperre der anderen. */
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
  const dlgBtn=t=>pg.click('.dlg .dbtns button:has-text("'+t+'")');
  const goals=()=>DB(()=>{const m=__fake.DB.matches.slice(-1)[0];return __fake.DB.goals.filter(g=>g.match_id===m.id)});



  const lob=()=>txt('#lobBody');
  const code=async()=>(await txt('#lobCode b')).trim();
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1') }catch(e){} });
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(1200);
  const c=(await txt('#lobCode b')).trim();
  await asUser(B); await setNick('Basti'); await join(c); await pg.waitForTimeout(1500);
  const m1=await mid();
  await DB(()=>{const m=__fake.DB.matches.slice(-1)[0]; m.mode='single'; m.detail='simple'; __fake.DB.match_players.filter(x=>x.match_id===m.id).forEach(x=>x.position=null); __fake.persist()});
  const r=await asOther(H,'start_match',{p_match:m1}); ok(r==='ok','Spiel gestartet: '+r);
  const dev=n=>DB(n=>{const m=__fake.DB.matches.slice(-1)[0];const p=__fake.DB.players.find(x=>x.nickname===n);const x=__fake.DB.match_players.find(y=>y.match_id===m.id&&y.player_id===p.id);return x?x.device:'nicht da'},n);
  // Basti (Mitspieler) zählt am eigenen Handy
  await asUser(B); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1500);
  ok(await vis('mine'),'Basti sieht die eigene Zählansicht');
  ok(/Basti/.test(await txt('#miBtns .migoal')),'… sein Name steht auf dem Tor-Knopf: '+(await txt('#miBtns .migoal')).replace(/\s+/g,' '));
  ok((await txt('#miMode')).includes('Nur ich')&&(await txt('#miMode')).includes('Alle zählen'),'… Umschalter „Nur ich | Alle zählen“ ist da');
  await pg.click('#miBtns .migoal'); await pg.waitForTimeout(900);
  ok(await miScore()!=='0:0','… eigenes Tor wird gezählt: '+await miScore());
  // Olli (Spieler, der angelegt hat) zählt ebenfalls nur seine eigenen Tore
  await asUser(H); await pg.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('__ktDev_')).forEach(k=>localStorage.removeItem(k)));; await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1500);   // eigenes Gerät: localStorage von Bastis Handy trennen
  ok(await vis('mine')&&!(await vis('match')),'Olli (Host) sieht ebenfalls nur die eigene Zählansicht');
  ok(/Olli/.test(await txt('#miBtns .migoal')),'… sein Name steht auf dem Knopf');
  ok(await dev('Olli')==='own','… Olli zählt am eigenen Handy: '+await dev('Olli'));
  // Olli: „Alle zählen“
  await pg.click('#miMode [data-cm="all"]'); await pg.waitForTimeout(1500);
  ok(await vis('match')&&!(await vis('mine')),'Olli: „Alle zählen“ öffnet den Zähl-Bildschirm für alle');
  ok(await dev('Olli')===null,'… Olli: device null (zählt für alle)');
  ok(await pg.evaluate(()=>__fake.DB.matches.slice(-1)[0].count_all===true),'… Flag count_all gesetzt');
  ok(await vis('mMode')&&(await txt('#mMode')).includes('Alle zählen'),'… Umschalter auch im Zähl-Bildschirm');
  // Basti ist gesperrt
  await asUser(B); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1800);
  ok(await vis('mine'),'Basti sieht weiter die eigene Ansicht');
  ok(/Olli zählt für alle/.test(await txt('#miMode')),'… gelber Hinweis: „Olli zählt für alle.“');
  ok(await pg.$eval('#miBtns .migoal',b=>b.disabled),'… sein Tor-Knopf ist aus');
  // Basti: Wieder ich → Bestätigung → Olli wieder eigenes Handy
  await pg.click('#miMode .cbanner button'); await pg.waitForTimeout(400);
  await dlgBtn('Nur ich'); await pg.waitForTimeout(1500);
  ok(await dev('Olli')==='own'&&await dev('Basti')==='own','„Wieder ich“: beide zählen wieder nur sich');
  ok(!(await pg.$('#miMode .cbanner')),'… Hinweis weg');
  ok(!(await pg.$eval('#miBtns .migoal',b=>b.disabled)),'… Knopf wieder aktiv');
  // Olli bemerkt den Wechsel
  await asUser(H); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1500);
  ok(await vis('mine'),'Olli landet wieder in der eigenen Zählansicht');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
