/* Browsertest: Mitspieler dazuholen (v3.74) – allein groß in der Mitte, danach kleiner Hinweis auf die Code-Pille. */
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
  await new Promise(r=>srv.listen(8196,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8196/',{waitUntil:'networkidle'});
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
  ok(!!(await pg.$('#lobBody .lpinv')),'Allein: Einladekarte in der Lobby');
  ok(/Zeig das deinen Mitspielern/.test(await txt('#lobBody .lpinv'))&&(await txt('#lobBody .lpinv .qrcode-num')).trim()===c,'… mit Überschrift und Code');
  ok(!!(await pg.$('#lobBody .lpinv .qrbig svg')),'… und QR-Code direkt sichtbar');
  ok(!(await pg.$('#lobBody .lpqrhint')),'Kein Hinweis, solange die Karte da ist');
  await pg.screenshot({path:'/tmp/einladen-allein.png'});
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(600);
  ok(!!(await pg.$('#lobBody .lpinv .qrbig svg')),'Nach Aktualisieren: QR bleibt (kein Flackern)');
  await pg.click('#lpInvQr'); await pg.waitForTimeout(400);
  ok(!!(await pg.$('.dlg .qrbig svg'))&&(await pg.textContent('.dlg')).includes(c),'QR antippen: groß im Fenster');
  await dlgBtn('Schließen'); await pg.waitForTimeout(200);
  // Tischlobby: gleiche Karte, kein Aufkleber-Hinweis
  await pg.evaluate(()=>{L.lobby.table_name='Vereinsheim';renderLobby()}); await pg.waitForTimeout(500);
  ok(!!(await pg.$('#lobBody .lpinv .qrbig svg'))&&!/Aufkleber/.test(await txt('#lobBody')),'Tischlobby: auch QR + Code, kein Hinweis auf Aufkleber');
  await pg.evaluate(()=>{L.lobby.table_name=null;renderLobby()});
  // Basti kommt dazu
  await asUser(B); await setNick('Basti'); await join(c);
  ok(!(await pg.$('#lobBody .lpinv')),'Zu zweit: Einladekarte weg');
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(1000);
  ok(!(await pg.$('#lobBody .lpinv')),'Auch beim Host weg');
  ok(/oben rechts/.test(await txt('#lobBody .lpqrhint')),'Kleiner Hinweis: Code steht oben rechts');
  await pg.screenshot({path:'/tmp/einladen-hinweis.png'});
  await pg.click('#lpHintOff'); await pg.waitForTimeout(400);
  ok(!(await pg.$('#lobBody .lpqrhint')),'„Nicht mehr zeigen“: Hinweis weg');
  ok(await pg.evaluate(()=>JSON.parse(localStorage.getItem('kt2_settings')).lobQrHint===true),'… gespeichert');
  await pg.evaluate(()=>pLobbyPoll(0)); await pg.waitForTimeout(600);
  ok(!(await pg.$('#lobBody .lpqrhint'))&&!!(await pg.$('#lobCode')),'Bleibt weg, Code-Pille bleibt');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
