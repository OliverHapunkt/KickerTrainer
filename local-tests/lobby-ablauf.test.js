/* Browsertest: Ablauf im Lobby-Abend (v3.46) – Einstellungsdialog, Vorschlag, Host setzt aus / spielt wieder mit. */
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
  await new Promise(r=>srv.listen(8156,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8156/',{waitUntil:'networkidle'});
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
  const code=async()=>(await txt('#lobBody .code')).trim();

  const F='66666666-0000-4000-8000-000000000006';
  await asUser(H); await setNick('Olli');
  await pg.click('#pcMode button:has-text("Doppel")'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")').catch(()=>{}); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  const c=await code();
  for(const [u,n] of [[B,'Basti'],[C,'Cleo'],[D,'Dani'],[E,'Emil'],[F,'Fred']]){ await asUser(u); await setNick(n); await join(c) }
  // Elo für den Ausgleich
  await DB(()=>{ const P=__fake.DB.players, r=(n,v)=>__fake.DB.ratings.push({player_id:P.find(p=>p.nickname===n).id,kind:'double',rating:v,games:10,wins:5});
    r('Basti',1200); r('Cleo',1100); r('Dani',900); r('Emil',800); __fake.persist() });
  await asUser(H); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(await pg.$('#lobSet')&&/Gleiche Aufstellung|Bank zuerst/.test(await lob()),'Host sieht die Einstellungs-Zeile mit Ablauf');
  ok(await pg.$('#lobSuggest'),'Knopf „Aufstellung vorschlagen“');
  await pg.click('#lobSet'); await pg.waitForTimeout(300); await pg.click('.dlg [data-s="rot"]'); await pg.waitForTimeout(400);
  ok((await pg.$$('.dlg .rotopt')).length===3,'Drei Abläufe zur Wahl');
  await pg.click('.dlg .rotopt[data-rot="bank"]'); await pg.waitForTimeout(100);
  await pg.click('.dlg #rotHost'); await pg.waitForTimeout(100);
  await pg.screenshot({path:'/tmp/rot_dlg.png'});
  await dlgBtn('Speichern & neu aufstellen'); await pg.waitForTimeout(1000);
  const L1=await DB(()=>{const D=__fake.DB,l=D.lobbies.slice(-1)[0],m=D.matches.filter(x=>x.lobby_id===l.id&&x.state==='lobby').pop();
    return {rot:l.rot,hp:l.host_plays,bal:l.balance,ps:D.match_players.filter(x=>x.match_id===m.id).map(x=>({n:D.players.find(p=>p.id===x.player_id).nickname,t:x.team}))}});
  ok(L1.rot==='bank'&&L1.hp===false&&L1.bal===true,'Gespeichert: Bank zuerst, Elo an, Host setzt aus');
  ok(L1.ps.length===4&&!L1.ps.some(p=>p.n==='Olli'),'Olli nicht in der Aufstellung: '+L1.ps.map(p=>p.n+p.t).join(' '));
  const sum=t=>L1.ps.filter(p=>p.t===t).map(p=>({Basti:1200,Cleo:1100,Dani:900,Emil:800,Fred:1000}[p.n])).reduce((a,b)=>a+b,0);
  ok(Math.abs(sum(1)-sum(2))<=200,'Teams ausgeglichen ('+sum(1)+' : '+sum(2)+')');
  ok(/Bank zuerst · Teams nach Elo · Host setzt aus/.test(await lob()),'Anzeige des Ablaufs');
  ok(/Du setzt aus und zählst nur/.test(await lob()),'Hinweis: Host zählt nur');
  await pg.screenshot({path:'/tmp/rot_lobby.png',fullPage:true});
  // Host setzt sich von der Bank selbst wieder ein → spielt wieder mit
  const me=await pid('Olli');
  const ps=L1.ps; const victim=await pid(ps.find(p=>p.t===1).n);
  await pg.click('#lobBody .lpseat[data-pid="'+victim+'"]'); await pg.waitForTimeout(300); await dlgBtn('Auf die Bank'); await pg.waitForTimeout(700);
  await pg.click('#lobBody .lpseat.free >> nth=0'); await pg.waitForTimeout(300); await dlgBtn('Ich spiele hier'); await pg.waitForTimeout(800);
  ok(await DB(()=>__fake.DB.lobbies.slice(-1)[0].host_plays===true),'Selbst eingesetzt: spielt wieder mit');
  ok(await pg.$('#lobSitOut'),'Host kann unter „Mehr“ aussetzen');
  await pg.click('#lobSitOut'); await pg.waitForTimeout(800);
  ok(await DB(()=>__fake.DB.lobbies.slice(-1)[0].host_plays===false),'Aussetzen: Host zählt nur');
  ok(/Du setzt aus/.test(await toasts()),'Hinweis „Du setzt aus und zählst nur“');
  await pg.click('#lobSuggest'); await pg.waitForTimeout(800);
  ok(/Neu aufgestellt/.test(await toasts())&&(await DB(()=>{const D=__fake.DB,l=D.lobbies.slice(-1)[0],m=D.matches.filter(x=>x.lobby_id===l.id&&x.state==='lobby').pop();return D.match_players.filter(x=>x.match_id===m.id).length}))===4,'Vorschlag füllt wieder vier Plätze');
  // Mitspieler sieht den Ablauf, aber keinen Knopf
  await asUser(B); await pg.click('#pResume'); await pg.waitForTimeout(900);
  ok(/Bank zuerst/.test(await lob())&&!(await pg.$('#lobSet'))&&!(await pg.$('#lobSuggest')),'Mitspieler: Ablauf sichtbar, keine Knöpfe');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
