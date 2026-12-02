/* Browsertest: Realtime-Klingel (v3.33).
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
  await new Promise(r=>srv.listen(8144,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ if(window.__fake && !sessionStorage.getItem('__nort')) window.__fake.rt = true });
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
    await pg.goto('http://127.0.0.1:8144/',{waitUntil:'networkidle'});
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


  const lob=()=>txt('#lobBody');
  console.log('== Lobby mit Realtime ==');
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")'); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(1200);
  const code=(await txt('#lobBody .code')).trim();
  await pg.evaluate(([b,c,d])=>{ [[b,'Basti'],[c,'Cleo'],[d,'Dani']].forEach(([u,n])=>__fake.DB.players.push({id:'p-'+n,user_id:u,nickname:n,kind:'account'})) },[B,C,D]);
  ok(await pg.evaluate(()=>RT.live),'Kanäle verbunden (RT.live)');
  ok(await pg.evaluate(()=>Object.keys(RT.ch).some(t=>t.startsWith('lobby:'))&&Object.keys(RT.ch).some(t=>t.startsWith('match:'))),'Lobby- und Spielkanal abonniert');
  // Basti tritt „von seinem Handy“ bei: ohne Klingel erst nach 20 s, mit Klingel sofort
  await pg.evaluate(()=>{ window.__fake.rt=false });
  await asOther(B,'join_lobby',{p_code:code}).catch(()=>{});
  await pg.waitForTimeout(4000);
  ok(!(await lob()).includes('Basti'),'Ohne Klingel: nach 4 s noch nichts (Abfrage nur alle 20 s)');
  await pg.evaluate(()=>{ window.__fake.rt=true; window.__fake.emit() });
  await pg.waitForTimeout(700);
  ok((await lob()).includes('Basti'),'Mit Klingel: Basti sofort sichtbar');
  await asOther(C,'join_lobby',{p_code:code}).catch(()=>{});
  await pg.waitForTimeout(700);
  ok((await lob()).includes('Cleo'),'Cleo kommt sofort auf die Bank');

  console.log('== Verbindung weg: zurück zur schnellen Abfrage ==');
  await pg.evaluate(()=>{ window.__fake.rt=false; window.__fake.drop() });
  await pg.evaluate(()=>pLobbyPoll()); await pg.waitForTimeout(400);
  ok(!(await pg.evaluate(()=>RT.live)),'Kanal nicht verbunden');
  await asOther(D,'join_lobby',{p_code:code}).catch(()=>{});
  await pg.waitForTimeout(3800);
  ok((await lob()).includes('Dani'),'Ohne Realtime nach ≤3 s per Abfrage da');

  ok(errs.length===0,'Keine Fehler'+(errs.length?': '+errs.join(' / '):''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
