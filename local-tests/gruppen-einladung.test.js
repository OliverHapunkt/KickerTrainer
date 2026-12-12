/* Browsertest: Gruppen-Einladungslink (v3.78) – Teilen, Begrüßung für Neue, Code bleibt erhalten. */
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
  await new Promise(r=>srv.listen(8185,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8185/',{waitUntil:'networkidle'});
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
  await asUser(H); await setNick('Olli');
  const gcode=await pg.evaluate(async()=>{const sb=await sbInit();const r=await sb.rpc('create_group',{p_name:'Stammtisch'});return r.data&&(r.data.invite_code||r.data.code)});
  const gid=await pg.evaluate(()=>__fake.DB.groups.slice(-1)[0].id);
  await pg.evaluate(()=>__fake.persist());
  // 1) Teilen
  await pg.evaluate(()=>{window.__sh=null; Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{window.__sh=d}})});
  await pg.evaluate(id=>{go('groups');grOpen(id)},gid); await pg.waitForTimeout(900);
  ok(!!(await pg.$('#grShare')),'Gruppe: Knopf „Einladungslink teilen“');
  await pg.click('#grShare'); await pg.waitForTimeout(300);
  const sh=await pg.evaluate(()=>window.__sh);
  ok(sh&&/\?group=/.test(sh.url)&&sh.url.endsWith(gcode)&&/Stammtisch/.test(sh.text),'Teilen-Menü bekommt Link ?group=CODE und Text mit Gruppennamen: '+(sh&&sh.url));
  // 2) Neuer ohne Konto öffnet den Link
  const pg2=await ctx.newPage(); const e2=[]; pg2.on('pageerror',e=>e2.push(e.message));
  await pg2.addInitScript(()=>{try{ localStorage.removeItem('sb-ihbyurdtfjwhpladpmwz-auth-token'); localStorage.removeItem('__fakeuid'); localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'})) }catch(e){}});
  await pg2.goto('http://127.0.0.1:8185/?group='+gcode,{waitUntil:'networkidle'}); await pg2.waitForTimeout(2500);
  const wt=await pg2.evaluate(()=>{const e=document.querySelector('.grwelcome');return e?e.textContent.replace(/\s+/g,' '):''});
  ok(/Einladung: „Stammtisch“/.test(wt),'Ohne Konto: Begrüßung mit Gruppenname: '+wt.slice(0,90));
  ok(/Konto anlegen und beitreten/.test(wt)&&/Ich habe schon ein Konto/.test(wt),'… mit „Konto anlegen und beitreten“ und „Ich habe schon ein Konto“');
  ok(!/group=/.test(pg2.url()),'Adresse aufgeräumt');
  // 3) Code überlebt: frische Seite (anderer Tab, kein sessionStorage), jetzt mit neuem Konto
  await pg2.close();
  const NEW='99999999-0000-4000-8000-000000000009';
  await pg.evaluate(u=>{__fake.DB.players.push({id:'88888888-0000-4000-8000-000000000008',user_id:u,nickname:'Neuling',kind:'account'}); __fake.persist()},NEW);
  await asUser(NEW);
  await pg.evaluate(()=>{ try{ localStorage.setItem('kt_group_ls', JSON.stringify({c:arguments[0]||'',t:Date.now()})) }catch(e){} });
  await pg.evaluate(c=>{ localStorage.setItem('kt_group_ls', JSON.stringify({c,t:Date.now()})); sessionStorage.clear(); },gcode);
  await pg.goto('http://127.0.0.1:8185/',{waitUntil:'networkidle'}); await pg.waitForTimeout(2500);
  const dt=await pg.evaluate(()=>{const d=document.querySelector('.dlg');return d?d.textContent:''});
  ok(/Dieser Gruppe beitreten/.test(dt),'Nach der Anmeldung (neuer Tab): Beitritts-Rückfrage kommt von selbst');
  // 4) alte Einladung (über 48 h) wird ignoriert
  await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  await pg.evaluate(c=>{ localStorage.setItem('kt_group_ls', JSON.stringify({c,t:Date.now()-49*3600*1000})); sessionStorage.clear() },gcode);
  ok(await pg.evaluate(()=>qrPending('group'))===null,'Einladung älter als 48 Stunden: verfällt');
  ok(errs.length===0&&e2.length===0,'Keine Fehler: '+errs.concat(e2).join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
