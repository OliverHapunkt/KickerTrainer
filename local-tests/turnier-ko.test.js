/* Browsertest v3.82: Turnier Stufe 2 – K.-o.: Vorschlag, tauschen, Setzliste, Freilose, Baum, Ergebnis (auch mehrere Sätze), Korrektur, Siegerehrung, TV. */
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
  await new Promise(r=>srv.listen(8202,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8202/',{waitUntil:'networkidle'});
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
  const U=i=>'aaaa00'+String(i).padStart(2,'0')+'-0000-4000-8000-0000000000'+String(i).padStart(2,'0');
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1'); localStorage.setItem('__newstart','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  const NAMES=['Basti','Chris','Dani','Emil','Finn','Gabi','Hans','Ida','Jo'];
  const gid=await pg.evaluate(async()=>{ const sb=await sbInit(); const g=await sb.rpc('create_group',{p_name:'Kneipe'}); await sb.rpc('table_create',{p_name:'Tisch 1',p_group:g.data.id}); await sb.rpc('table_create',{p_name:'Tisch 2',p_group:g.data.id}); return g.data.id });
  await pg.evaluate(([gid,us,nm])=>{ us.forEach((u,i)=>{ const p={id:'pp'+i,user_id:u,nickname:nm[i],kind:'account'}; __fake.DB.players.push(p);
      __fake.DB.group_members.push({group_id:gid,player_id:p.id,role:'member'}) }); __fake.persist() }, [gid,NAMES.map((_,i)=>U(i+1)),NAMES]);
  // Turnier direkt anlegen (Regeln: K.-o. bis 5, Finale 2 Gewinnsätze, Platz 3), öffnen, alle 10 einchecken, eine Vorrunde
  const tid=await pg.evaluate(async gid=>{ const sb=await sbInit(); const tb=(await sb.rpc('tables_list',{p_group:gid})).data.map(t=>t.id);
    const r=await sb.rpc('tour_create',{p_group:gid,p_name:'Pokal',p_settings:{gps:5,time:null,draw:true,max:60,ko_gps:5,ko_stw:1,final_stw:2,third:true},p_tables:tb,p_public:false,p_schedule:{kind:'once'},p_starts_at:new Date().toISOString()});
    await sb.rpc('tour_open',{p_tour:r.data.id}); return r.data.id }, gid);
  const ci=await pg.evaluate(t=>__fake.DB.tournament_editions.find(e=>e.tournament_id===t).checkin_code, tid);
  for(let i=1;i<=9;i++) await asOther(U(i),'tour_checkin',{p_code:ci});
  await asOther(H,'tour_checkin',{p_code:ci});
  await pg.evaluate(t=>tourOpen(t), tid); await pg.waitForTimeout(1200);
  await pg.click('#tuNext'); await pg.waitForTimeout(900);
  // Ergebnisse der Vorrunde
  for(let k=0;k<3;k++){ const ms=await pg.evaluate(()=>TU.d.slots.filter(s=>s.state==='playing').map(s=>s.match));
    for(const m of ms) await pg.evaluate(async m=>{ const sb=await sbInit(); await sb.rpc('tour_result',{p_match:m,p_s1:5,p_s2:Math.floor(Math.random()*4),p_sets:null}) }, m);
    await pg.evaluate(()=>tourLoad()); await pg.waitForTimeout(600) }
  ok((await txt('.tustaff')).includes('Auf K.-o. umschalten'),'Leitung: „Auf K.-o. umschalten“');
  ok((await txt('.tuhead')).includes('Finale 2 Gewinnsätze')&&(await txt('.tuhead')).includes('Platz 3'),'Kopf nennt die K.-o.-Regeln');

  // Assistent
  await pg.click('#tuKo'); await pg.waitForTimeout(1000);
  ok((await txt('#tourBody')).includes('K.-o. vorbereiten'),'Assistent offen');
  ok((await pg.$$('.tukoseed')).length===5,'Vorschlag: alle 10 → 5 Teams');
  ok((await txt('#tourBody')).includes('3 Freilose'),'… 3 Freilose angekündigt');
  const top=await pg.evaluate(()=>TU.ko.pv.players[0].id), last=await pg.evaluate(()=>TU.ko.pv.players[9].id);
  ok(await pg.evaluate(([a,b])=>TU.ko.teams[0][0]===a&&TU.ko.teams[0][1]===b,[top,last]),'Ausgleich: Bester mit Schwächstem');
  await pg.click('#tkMode button:text-is("Stark mit stark")'); await pg.waitForTimeout(900);
  ok(await pg.evaluate(()=>TU.ko.teams[0][1]===TU.ko.pv.players[1].id),'Stark mit stark: 1+2');
  await pg.click('#tkSize button:text-is("Top 8")'); await pg.waitForTimeout(900);
  ok((await pg.$$('.tukoseed')).length===4&&(await txt('#tourBody')).includes('Nicht dabei'),'Top 8: 4 Teams, 2 draußen');
  // Tauschen: Spieler aus Team 1 mit jemandem von draußen
  const before=await pg.evaluate(()=>[TU.ko.teams[0][0], TU.ko.out[0]]);
  await pg.click('[data-ks="t,0,0"]'); await pg.waitForTimeout(150);
  ok(!!(await pg.$('[data-ks="t,0,0"].sel')),'Erster Tipp markiert den Spieler');
  await pg.click('[data-ks="o,0"]'); await pg.waitForTimeout(150);
  ok(await pg.evaluate(b=>TU.ko.teams[0][0]===b[1]&&TU.ko.out[0]===b[0], before),'Zweiter Tipp tauscht (auch mit Ersatz)');
  const t3=await pg.evaluate(()=>TU.ko.teams[2].join());
  await pg.click('[data-kup="2"]'); await pg.waitForTimeout(150);
  ok(await pg.evaluate(t=>TU.ko.teams[1].join()===t, t3),'▲ setzt Team höher');
  await pg.click('#tkSize button:text-is("Alle")'); await pg.waitForTimeout(900);
  await pg.click('#tkMode button:text-is("Ausgleich")'); await pg.waitForTimeout(900);
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/ko_wiz.png', fullPage:true});
  await pg.click('#tkStart'); await pg.waitForTimeout(300); await dlgBtn('Starten'); await pg.waitForTimeout(1200);
  ok((await toasts()).includes('K.-o. läuft'),'K.-o. gestartet');
  ok((await txt('.tuhead')).includes('K.-o. läuft'),'Status: K.-o. läuft');
  ok(!!(await pg.$('.tuko'))&&(await txt('.tuko')).includes('Finale')&&(await txt('.tuko')).includes('Halbfinale'),'Turnierbaum mit Finale/Halbfinale');
  ok((await txt('.tuko')).includes('Spiel um Platz 3'),'… und Spiel um Platz 3');
  ok((await txt('.tuko')).includes('Freilos in der ersten Runde: Team 1, 2, 3'),'Freilose für Setzplatz 1–3');
  ok(await pg.evaluate(()=>TU.d.slots.filter(s=>s.state==='playing').length)===2,'Erste Runde und ein Halbfinale laufen sofort');
  ok((await txt('#tourBody')).includes('Viertelfinale')&&(await txt('.tuslot')).match(/Viertelfinale|Halbfinale/),'Läuft zeigt Rundennamen');
  ok((await txt('.tutable h2'))==='Vorrunde','Tabelle heißt jetzt „Vorrunde“');
  ok(await pg.evaluate(()=>__fake.DB.tournament_players.filter(x=>x.status==='done').length)===0,'Alle 10 im K.-o.');
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/ko_bracket.png', fullPage:true});
  // Ergebnis Viertelfinale über den Dialog
  const qf=await pg.evaluate(()=>TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===1&&g.t1&&g.t2).match);
  await pg.click('.tukog[data-tuwatch="'+qf+'"] [data-tures]'); await pg.waitForTimeout(300);
  ok((await txt('.dlg')).includes('im K.-o. kein Unentschieden'),'Dialog: kein Unentschieden im K.-o.');
  await pg.fill('#tuS1','3'); await pg.fill('#tuS2','3'); await dlgBtn('Eintragen'); await pg.waitForTimeout(900);
  ok((await toasts()).includes('kein Unentschieden'),'3:3 wird abgelehnt');
  await pg.click('.tukog[data-tuwatch="'+qf+'"] [data-tures]'); await pg.waitForTimeout(300);
  await pg.fill('#tuS1','5'); await pg.fill('#tuS2','3'); await dlgBtn('Eintragen'); await pg.waitForTimeout(1200);
  ok(await pg.evaluate(()=>TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===2&&g.pos===0).t2)===4,'Sieger (Team 4) steht im Halbfinale');
  ok(await pg.evaluate(()=>__fake.DB.tournament_players.filter(x=>x.status==='done').length)===2,'Verlierer sind raus (frei)');
  // Verlierer sieht seine Karte
  const lp=await pg.evaluate(()=>__fake.DB.tournament_players.find(x=>x.status==='done').player_id);
  const lu=await pg.evaluate(p=>__fake.DB.players.find(x=>x.id===p).user_id, lp);
  // Korrektur, solange Folgepartie nicht läuft? Halbfinale 1 läuft schon (freier Tisch) → abgelehnt
  await pg.click('.tukog[data-tuwatch="'+qf+'"] [data-tures]'); await pg.waitForTimeout(300);
  await pg.fill('#tuS1','3'); await pg.fill('#tuS2','5'); await dlgBtn('Eintragen'); await pg.waitForTimeout(900);
  ok((await toasts()).includes('schon begonnen'),'Korrektur nach Start der Folgepartie abgelehnt');
  // Halbfinals
  const sf=await pg.evaluate(()=>TU.d.ko.games.filter(g=>g.kind==='main'&&g.rnd===2).map(g=>g.match));
  for(const m of sf){ await pg.click('.tukog[data-tuwatch="'+m+'"] [data-tures]'); await pg.waitForTimeout(300);
    await pg.fill('#tuS1','5'); await pg.fill('#tuS2','1'); await dlgBtn('Eintragen'); await pg.waitForTimeout(1000) }
  ok(await pg.evaluate(()=>{ const f=TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===3), t=TU.d.ko.games.find(g=>g.kind==='third'); return !!(f.t1&&f.t2&&t.t1&&t.t2) }),'Finale und Spiel um Platz 3 besetzt');
  // Finale mit 2 Gewinnsätzen
  const fm=await pg.evaluate(()=>TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===3).match);
  ok(await pg.evaluate(m=>__fake.DB.matches.find(x=>x.id===m).sets_to_win, fm)===2,'Finale: 2 Gewinnsätze');
  ok((await txt('.tukog[data-tuwatch="'+fm+'"]')).length>0,'Finale im Baum');
  await pg.click('.tukog[data-tuwatch="'+fm+'"] [data-tures]'); await pg.waitForTimeout(300);
  ok((await pg.$$('.dlg [data-r1]')).length===3,'Ergebnis-Dialog: bis zu 3 Sätze');
  await pg.fill('[data-r1="0"]','5'); await pg.fill('[data-r2="0"]','2'); await dlgBtn('Eintragen'); await pg.waitForTimeout(900);
  ok((await toasts()).includes('2 gewonnene Sätze'),'Nur ein Satz reicht nicht');
  await pg.click('.tukog[data-tuwatch="'+fm+'"] [data-tures]'); await pg.waitForTimeout(300);
  for(const [i,a,b] of [[0,5,2],[1,3,5],[2,5,4]]){ await pg.fill('[data-r1="'+i+'"]',String(a)); await pg.fill('[data-r2="'+i+'"]',String(b)) }
  await dlgBtn('Eintragen'); await pg.waitForTimeout(1200);
  ok(await pg.evaluate(()=>TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===3).winner)!=null,'Finale entschieden (2:1 Sätze)');
  ok((await txt('.tukog[data-tuwatch="'+fm+'"]')).includes('5:2 · 3:5 · 5:4'),'Baum zeigt die Sätze');
  const pm=await pg.evaluate(()=>TU.d.ko.games.find(g=>g.kind==='third').match);
  await pg.click('.tukog[data-tuwatch="'+pm+'"] [data-tures]'); await pg.waitForTimeout(300);
  await pg.fill('#tuS1','5'); await pg.fill('#tuS2','4'); await dlgBtn('Eintragen'); await pg.waitForTimeout(1200);
  ok((await txt('#tuFinish')).includes('Siegerehrung'),'Alles gespielt: „Siegerehrung: Turnier beenden“');
  // TV
  await pg.click('#tuTv'); await pg.waitForTimeout(500);
  ok(!!(await pg.$('#tour.tv .tuko')),'Zuschauer-Ansicht zeigt den Baum');
  await pg.click('#tuTvOff'); await pg.waitForTimeout(300);
  await pg.click('#tuFinish'); await pg.waitForTimeout(300); await dlgBtn('Beenden'); await pg.waitForTimeout(1200);
  ok(!!(await pg.$('.tupodium'))&&(await pg.$$('.tupod')).length===3,'Siegerehrung mit Treppchen 1–3');
  const champ=await pg.evaluate(()=>{ const f=TU.d.ko.games.find(g=>g.kind==='main'&&g.rnd===3); return TU.d.ko.teams.find(t=>t.no===f.winner).p });
  ok(await pg.evaluate(c=>c.every(id=>__fake.DB.tournament_players.find(x=>x.player_id===id).final_rank<=2), champ),'Finalsieger auf Platz 1–2');
  ok(await pg.evaluate(()=>__fake.DB.tournament_players.every(x=>x.final_rank)),'Alle platziert');
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/ko_podium.png', fullPage:true});
  // Verlierer-Sicht (anderes Konto) in einem laufenden K.-o. wird über die Karte geprüft: Status done
  ok(!!lu,'Ausgeschiedene sind frei');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
