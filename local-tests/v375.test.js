/* Browsertest v3.75: Zählen am eigenen Handy als Standard, Rückkehr in die Lobby nach Abbruch, Herausfordern erst wenn das Spiel steht. */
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
  await new Promise(r=>srv.listen(8198,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8198/',{waitUntil:'networkidle'});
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
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(1200);
  const c=await code();
  await asUser(B); await setNick('Basti'); await join(c); await pg.waitForTimeout(1500);
  const dev=n=>DB(n=>{const m=__fake.DB.matches.slice(-1)[0];const p=__fake.DB.players.find(x=>x.nickname===n);const x=__fake.DB.match_players.find(y=>y.match_id===m.id&&y.player_id===p.id);return x?x.device:'nicht da'},n);
  ok(await dev('Basti')==='own','Mitspieler (nicht Zähler) zählt standardmäßig am eigenen Handy: '+await dev('Basti'));
  ok(/Eigenes Handy/.test(await txt('#lobDev .chip.on').catch(()=>'')),'… Chip „Eigenes Handy“ ist gewählt');
  // Bewusst anders gewählt bleibt so
  await pg.click('#lobDev [data-dev=""]'); await pg.waitForTimeout(800);
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(1500);
  ok(await dev('Basti')===null,'„Zähl-Handy“ bewusst gewählt: bleibt, wird nicht zurückgestellt');
  // Herausfordern nur bei stehendem Spiel
  ok(!(await pg.evaluate(()=>qGameSet())),'Nur zwei von vier Plätzen: Spiel steht nicht');
  ok(!(await pg.$('#qGo'))&&!(await pg.$('.hfcard')),'… kein Herausfordern, keine Karte');
  await asUser(H); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(1000);
  ok(!(await pg.$('#qGuestTeam'))&&!(await pg.$('.hfcard')),'Auch beim Host: kein „Gast fordert heraus“ ohne stehendes Spiel');
  // Nach Abbruch zurück in die Lobby, nicht ins Spielmenü
  await asUser(B); await pg.click('#pResume').catch(()=>{}); await pg.waitForTimeout(900);
  await pg.evaluate(()=>{ miStop(); pLobbyStop(); const id=L.id; pEndAfter(id,'done','cancel') }); await pg.waitForTimeout(1500);
  ok(await vis('lobby'),'Nach bestätigtem Abbruch: wieder in der Lobby');
  ok(!(await vis('play')),'… nicht im Spielmenü');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
