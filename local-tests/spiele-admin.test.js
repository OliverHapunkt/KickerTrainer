/* Browsertest v3.83: Spielmenü zeigt alle Spiele (Namen nur wenn sichtbar), Alle/Meine, Ältere laden, Admin löscht jedes beendete Spiel. */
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
  await new Promise(r=>srv.listen(8203,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8203/',{waitUntil:'networkidle'});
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
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1'); localStorage.setItem('__newstart','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  // Fremde: Xaver (nicht in Rangliste) gegen Yvonne (in Rangliste), 3 Tage alt; dazu 25 ältere fremde Spiele; eigenes Spiel gegen Gast
  await pg.evaluate(()=>{ const D=__fake.DB, me=D.players.find(p=>p.nickname==='Olli');
    D.players.push({id:'px',user_id:'u-x',nickname:'Xaver',kind:'account',ranking_opt_in:false},{id:'py',user_id:'u-y',nickname:'Yvonne',kind:'account',ranking_opt_in:true},{id:'pg1',nickname:'Opa',kind:'guest',owner_id:me.id});
    const add=(id,host,a,b,ago,st)=>{ const t=new Date(Date.now()-ago).toISOString(); D.matches.push({id,host_id:host,mode:'single',detail:'simple',goals_per_set:5,sets_to_win:1,state:st,started_at:t,finished_at:t,category:'ranked',rev:0});
      D.match_players.push({match_id:id,player_id:a,team:1,is_host:true},{match_id:id,player_id:b,team:2,is_host:false});
      D.match_sets.push({match_id:id,set_no:1,score1:5,score2:3,winner_team:1}) };
    add('mx1','px','px','py',3*864e5,'confirmed');
    for(let i=0;i<25;i++) add('mo'+i,'py','py','px',(4+i)*864e5,'confirmed');
    add('mm1',me.id,me.id,'pg1',36e5,'confirmed');
    __fake.persist() });
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  const rows=()=>pg.$$eval('.prc .mrow',r=>r.map(x=>x.textContent));
  ok((await txt('.prc')).includes('Letzte Spiele'),'Karte „Letzte Spiele“');
  if(await pg.$('#prcV .chip.on:text-is("Meine")')){ await pg.click('#prcV .chip:text-is("Alle")'); await pg.waitForTimeout(800) }
  let r=await rows();
  ok(r.length===20,'Alle: erste Seite 20 Spiele');
  ok(r[0].includes('Olli')&&r[0].includes('Opa'),'Eigenes Spiel oben, mit Gast-Namen');
  ok(r[1].includes('Spieler')&&r[1].includes('Yvonne')&&!r[1].includes('Xaver'),'Fremdes Spiel: Xaver (nicht in Rangliste) als „Spieler“, Yvonne mit Namen');
  ok(await pg.$eval('.prc .mrow >> nth=1',x=>x.classList.contains('noopen')&&!x.dataset.mid),'Fremdes Spiel nicht zu öffnen');
  ok((await txt('.prc')).includes('erscheint als „Spieler“'),'Hinweis erklärt das');
  await pg.click('#prcMore'); await pg.waitForTimeout(900);
  ok((await rows()).length===27,'„Ältere Spiele“ lädt den Rest (27)');
  ok(!(await pg.$('#prcMore')),'… danach kein Knopf mehr');
  await pg.click('#prcV .chip:text-is("Meine")'); await pg.waitForTimeout(900);
  r=await rows(); ok(r.length===1&&r[0].includes('Opa'),'Meine: nur das eigene Spiel');
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  ok(await pg.$('#prcV .chip.on:text-is("Meine")'),'Auswahl bleibt gemerkt');
  await pg.click('#prcV .chip:text-is("Alle")'); await pg.waitForTimeout(900);
  // Admin
  await pg.evaluate(()=>{ localStorage.setItem('__fakeadmin','1') });
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  ok(await pg.$eval('.prc .mrow >> nth=1',x=>x.dataset.mid==='mx1'),'Admin kann fremde Spiele öffnen');
  ok((await rows())[1].includes('Xaver'),'… und sieht alle Namen');
  await pg.click('.prc .mrow >> nth=1'); await pg.waitForTimeout(1200);
  ok(!!(await pg.$('#lobAdmDel')),'Details: „Als Admin löschen“');
  await pg.click('#lobAdmDel'); await pg.waitForTimeout(300); await dlgBtn('Löschen'); await pg.waitForTimeout(1500);
  ok((await toasts()).includes('Spiel gelöscht'),'Gelöscht');
  ok(await pg.evaluate(()=>!__fake.DB.matches.some(m=>m.id==='mx1')),'… weg aus der Datenbank');
  ok(await vis('play'),'… zurück im Spielmenü');
  await pg.waitForTimeout(800);
  ok(!(await pg.$('.prc [data-mid="mx1"]')),'Liste ohne das gelöschte Spiel');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
