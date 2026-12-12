/* Browsertest v3.81: Turnier-Termine (monatlich, eigene Termine, Jetzt starten, Zusatztermin, Pause, Anmeldung je Termin). */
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
  await new Promise(r=>srv.listen(8201,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8201/',{waitUntil:'networkidle'});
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
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1'); localStorage.setItem('__newstart','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  const gid=await pg.evaluate(async()=>{ const sb=await sbInit(); const g=await sb.rpc('create_group',{p_name:'Kneipe'}); await sb.rpc('table_create',{p_name:'Tisch 1',p_group:g.data.id}); await pLoadMe(); return g.data.id });
  const newTour=async(mode)=>{ await pg.evaluate(g=>{ tourNew(g) },gid); await pg.waitForTimeout(300); await dlgBtn(mode); await pg.waitForTimeout(500) };
  // 1) Monatlich, alle Einstellungen auf einer Seite
  await newTour('Alle Einstellungen');
  ok(!!(await pg.$('#teSave'))&&!!(await pg.$('#teGps')),'Alle Einstellungen: eine Seite mit Speichern');
  await pg.fill('#teName','Erster Samstag');
  await pg.click('#teKind button:has-text("Monatlich")'); await pg.waitForTimeout(250);
  ok(!!(await pg.$('#teNth')),'Monatlich: Auswahl 1./2./3./4./letzten');
  await pg.click('#teNth button:has-text("letzten")'); await pg.waitForTimeout(250);
  ok((await txt('#tourEditBody')).includes('jeden letzten'),'… Hinweis „jeden letzten …“');
  await pg.click('#teSave'); await pg.waitForTimeout(1200);
  ok(await vis('tour')&&(await txt('.tumeta')).includes('jeden letzten'),'Turnierseite zeigt den Monatsrhythmus');
  ok(await pg.evaluate(()=>__fake.DB.tournaments.slice(-1)[0].schedule.nth)===-1,'… gespeichert als n = letzter');
  // 2) Eigene Termine
  await newTour('Schritt für Schritt');
  await pg.fill('#teName','Unregelmäßig');
  await pg.click('#teKind button:has-text("Eigene Termine")'); await pg.waitForTimeout(250);
  ok((await pg.$$('[data-tdd]')).length===1,'Eigene Termine: eine Zeile vorbelegt');
  await pg.click('#teDateAdd'); await pg.waitForTimeout(200); await pg.click('#teDateAdd'); await pg.waitForTimeout(200);
  ok((await pg.$$('[data-tdd]')).length===3,'… weitere Termine hinzufügen');
  await pg.click('[data-tdx="2"]'); await pg.waitForTimeout(200);
  ok((await pg.$$('[data-tdd]')).length===2,'… und entfernen');
  for(let i=0;i<4;i++){ await pg.click('#teNext'); await pg.waitForTimeout(400) }
  ok((await txt('#tourEditBody')).includes('2 Termine'),'Übersicht: 2 Termine');
  await pg.click('#teNext'); await pg.waitForTimeout(1200);
  ok(await vis('tour'),'Angelegt');
  ok(await pg.evaluate(()=>TU.d.schedule.kind==='dates'&&TU.d.upcoming.length===1),'Nächster Termin + 1 weiterer');
  // Zusatztermin
  await pg.click('#tuAddE'); await pg.waitForTimeout(300); await dlgBtn('Hinzufügen'); await pg.waitForTimeout(1000);
  ok((await toasts()).includes('Termin hinzugefügt')&&(await pg.$$('.tudate')).length===2,'Zusatztermin');
  // Anmelden für einen späteren Termin
  await pg.click('[data-tureg] >> nth=0'); await pg.waitForTimeout(900);
  ok((await txt('#tourBody .tudate')).includes('du bist dabei'),'Für einen späteren Termin angemeldet');
  await pg.click('[data-tuunreg] >> nth=0'); await pg.waitForTimeout(900);
  ok(!(await txt('#tourBody .tudate')).includes('du bist dabei'),'… und wieder abgemeldet');
  // 3) Wöchentlich + Pause
  await newTour('Alle Einstellungen');
  await pg.fill('#teName','Dienstags'); await pg.click('#teKind button:has-text("Jede Woche")'); await pg.waitForTimeout(200);
  await pg.click('#teSave'); await pg.waitForTimeout(1200);
  await pg.click('#tuPause'); await pg.waitForTimeout(300); await dlgBtn('Pausieren'); await pg.waitForTimeout(1000);
  ok((await txt('.tumeta')).includes('pausiert'),'Serie pausiert (Kopf zeigt es)');
  ok(!!(await pg.$('#tuResume')),'… Fortsetzen angeboten');
  await pg.click('#tuResume'); await pg.waitForTimeout(1000);
  ok(!(await txt('.tumeta')).includes('pausiert')&&(await pg.$$('.tudate:not(.off)')).length>=3,'Fortgesetzt: wieder geplante Termine');
  await pg.click('#tuEndS'); await pg.waitForTimeout(300); await dlgBtn('Beenden'); await pg.waitForTimeout(1000);
  ok((await txt('.tumeta')).includes('Serie beendet'),'Serie beendet');
  // 4) Jetzt starten
  await newTour('Schritt für Schritt');
  await pg.fill('#teName','Spontan'); await pg.click('#teNow'); await pg.waitForTimeout(500);
  ok(await pg.evaluate(()=>TE.step===2),'Jetzt starten: weiter zu den Tischen');
  await pg.click('#teQuick'); await pg.waitForTimeout(1500);
  ok(await vis('tour')&&!!(await pg.$('.tuci')),'… angelegt und sofort geöffnet: Check-in-Code da');
  ok((await txt('.tustaff')).includes('Runde 1 starten'),'… nächster Schritt: Runde 1');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
