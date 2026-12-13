/* Browsertest v3.80: Turnier Stufe 1 – anlegen (Schritt für Schritt), öffnen, einchecken, Runde, zählen, Tabelle, Ergebnis eintragen, Liste, TV. */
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
  await new Promise(r=>srv.listen(8200,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8200/',{waitUntil:'networkidle'});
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
  const U=i=>'aaaa00'+String(i).padStart(2,'0')+'-0000-4000-8000-0000000000'+String(i).padStart(2,'0');
  await pg.addInitScript(()=>{ try{ localStorage.setItem('__ktMoreClosed','1'); localStorage.setItem('__newstart','1') }catch(e){} });
  await asUser(H); await setNick('Olli');
  // Gruppe, 2 Tische, 7 weitere Spieler (direkt in der Fake-DB)
  const gid=await pg.evaluate(async()=>{ const sb=await sbInit(); const g=await sb.rpc('create_group',{p_name:'Kneipe'}); await sb.rpc('table_create',{p_name:'Tisch 1',p_group:g.data.id}); await sb.rpc('table_create',{p_name:'Tisch 2',p_group:g.data.id}); return g.data.id });
  await pg.evaluate(([gid,us])=>{ us.forEach((u,i)=>{ const p={id:'pp'+i,user_id:u,nickname:['Basti','Chris','Dani','Emil','Finn','Gabi','Hans'][i],kind:'account'}; __fake.DB.players.push(p);
      __fake.DB.group_members.push({group_id:gid,player_id:p.id,role:'member'}) }); __fake.persist() }, [gid,[1,2,3,4,5,6,7].map(U)]);
  // Anlegen über die Gruppe
  await pg.evaluate(()=>{ GR.sub='groups'; GR.list=null; GR.tried=false; GR.open=null; go('groups') }); await pg.waitForTimeout(900);
  await pg.click('#groupsBody [data-gid]'); await pg.waitForTimeout(900);
  ok((await txt('#groupsBody')).includes('Turniere'),'Gruppe zeigt Karte „Turniere“');
  await pg.click('#tgNew'); await pg.waitForTimeout(300);
  ok((await txt('.dlg')).includes('Schritt für Schritt')&&(await txt('.dlg')).includes('Alle Einstellungen'),'Auswahl: Schritt für Schritt oder alle Einstellungen');
  await dlgBtn('Schritt für Schritt'); await pg.waitForTimeout(400);
  ok(await vis('touredit'),'Assistent offen');
  await pg.click('#teNext'); await pg.waitForTimeout(200);
  ok((await toasts()).includes('mindestens 3 Zeichen'),'Ohne Namen geht es nicht weiter');
  await pg.fill('#teName','Dienstags-DYP');
  await pg.click('#teKind button:has-text("Jede Woche")'); await pg.waitForTimeout(200);
  await pg.click('#teNext'); await pg.waitForTimeout(700);
  ok((await pg.$$('[data-tet]')).length===2,'Schritt 2: beide Gruppentische zur Auswahl');
  ok(await pg.$$eval('[data-tet]',c=>c.every(x=>x.checked)),'… standardmäßig ausgewählt');
  await pg.click('#teNext'); await pg.waitForTimeout(300);
  ok((await txt('#tourEditBody')).includes('Monster-DYP'),'Schritt 3: Vorrunde');
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/tu_wiz3.png', fullPage:true});
  await pg.evaluate(()=>{ TE.f.gps=3 }); await pg.click('#teTimeL button:text-is("6")'); await pg.waitForTimeout(200);
  await pg.click('#teNext'); await pg.waitForTimeout(200);
  ok((await txt('#tourEditBody')).includes('Gewinnsätze im Finale'),'Schritt 4: K.-o.-Regeln');
  await pg.click('#teThird button:text-is("Ja")'); await pg.waitForTimeout(150);
  await pg.click('#teNext'); await pg.waitForTimeout(200);
  await pg.click('#tePub button >> nth=1'); await pg.waitForTimeout(200);
  await pg.click('#teNext'); await pg.waitForTimeout(200);
  ok((await txt('#tourEditBody')).includes('jeden')&&(await txt('#tourEditBody')).includes('6 min'),'Übersicht fasst zusammen');
  await pg.click('#teNext'); await pg.waitForTimeout(1000);
  ok(await vis('tour'),'Angelegt → Turnierseite');
  ok((await txt('#tourBody')).includes('Dienstags-DYP')&&(await txt('#tourBody')).includes('Anmeldung offen'),'Name und Status');
  ok(!!(await pg.$('#tuShare'))&&!!(await pg.$('#tuNext')),'Anmeldelink teilen + Hauptknopf der Leitung');
  ok((await txt('#tourBody')).includes('Weitere Termine')&&(await pg.$$('.tudate')).length===3,'Weitere Termine: 3 geplant (wöchentlich, 4 im Voraus)');
  ok(/jeden \w+/.test(await txt('.tuhead')),'Kopf zeigt den Rhythmus: '+(await txt('.tumeta')).replace(/\s+/g,' '));
  // Leitung sagt den 3. Termin ab
  await pg.click('.tudate >> nth=1 >> [data-tueg]'); await pg.waitForTimeout(300);
  await dlgBtn('Termin absagen'); await pg.waitForTimeout(300); await dlgBtn('Absagen'); await pg.waitForTimeout(900);
  ok((await toasts()).includes('Termin abgesagt'),'Einzelnen Termin abgesagt');
  ok((await pg.$$('.tudate.off')).length===1,'… erscheint durchgestrichen (wieder ansetzbar)');
  ok((await txt('#tuNext')).includes('Turnier öffnen'),'Als Nächstes: Turnier öffnen');
  const tcode=await pg.evaluate(()=>TU.d.code);
  // Öffnen
  await pg.click('#tuNext'); await pg.waitForTimeout(900);
  const ci=await pg.evaluate(()=>TU.d.edition.checkin);
  ok(!!ci&&(await txt('.tuci')).includes(ci),'Check-in-Code erscheint bei der Leitung: '+ci);
  ok((await txt('#tuNext')).includes('Runde 1 starten')&&await pg.$eval('#tuNext',b=>b.disabled),'Runde 1 erst ab 4 Eingecheckten');
  for(const i of [1,2,3,4,5,6,7]) await asOther(U(i),'tour_checkin',{p_code:ci});
  await asOther(H,'tour_checkin',{p_code:ci});
  await pg.evaluate(()=>tourLoad()); await pg.waitForTimeout(700);
  ok((await txt('.tustaff')).includes('8 eingecheckt'),'8 eingecheckt');
  await pg.click('#tuNext'); await pg.waitForTimeout(1000);
  ok((await toasts()).includes('Runde 1: 2 Partien'),'Runde 1: 2 Partien');
  ok((await pg.$$('.tuslot')).length===2,'Läuft: 2 Tische belegt');
  ok((await txt('#tourBody')).includes('Tisch 1')&&(await txt('#tourBody')).includes('Tisch 2'),'… mit Tischnamen');
  // Runde 2 sofort: Partien warten
  await pg.click('#tuNext'); await pg.waitForTimeout(900);
  ok((await pg.$$('.tuq')).length===2,'Runde 2 überlappend: 2 Partien als Nächstes');
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/tu_staff.png', fullPage:true});
  // Basti über den Anmeldelink
  const bSlot=await pg.evaluate(()=>{ const s=TU.d.slots.find(x=>x.state==='playing'); return {m:s.match, ids:s.t1.concat(s.t2)} });
  const who=await pg.evaluate(ids=>__fake.DB.players.find(p=>p.id===ids[0]).user_id, bSlot.ids);
  cur=who;
  await pg.addInitScript(([u])=>{ try{ localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}})); localStorage.setItem('__fakeuid', u) }catch(e){} }, [who]);
  await pg.goto('http://127.0.0.1:8200/?turnier='+tcode,{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  await pg.evaluate(async()=>{ PL=Object.assign(PL0(),{uid:CL.user.id}); await pLoadMe() });   // gleiches Testgerät, anderes Konto
  ok(await vis('tour'),'Anmeldelink öffnet die Turnierseite');
  ok((await txt('.tume')).includes('Du spielst jetzt'),'Spieler sieht: Du spielst jetzt');
  ok(/Tisch [12]/.test(await txt('.tunow')),'… mit Tisch: '+(await txt('.tunow')).replace(/\s+/g,' '));
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/tu_player.png', fullPage:true});
  await pg.click('#tuCount'); await pg.waitForTimeout(1200);
  ok(await vis('mine'),'Zum Zählen → eigene Zählansicht');
  ok((await txt('#miSets')).includes('⏱'),'Zeitlimit-Uhr sichtbar');
  if(process.env.SHOTS) await pg.screenshot({path:'/tmp/tu_mine.png', fullPage:true});
  for(let i=0;i<3;i++){ await pg.click('#miBtns .migoal'); await pg.waitForTimeout(700) }
  await pg.waitForTimeout(3500);
  ok(await vis('tour'),'Nach dem letzten Tor zurück auf der Turnierseite');
  ok(await pg.evaluate(m=>__fake.DB.matches.find(x=>x.id===m).state,bSlot.m)==='confirmed','Partie sofort bestätigt');
  ok((await txt('.tutable')).includes('Tabelle'),'Tabelle sichtbar');
  ok(await pg.evaluate(()=>TU.d.standings[0].pts)>=2,'Sieger mit 2 Punkten vorn');
  ok(await pg.evaluate(()=>TU.d.slots.filter(s=>s.state==='playing').length)===2,'Freier Tisch bekommt sofort die nächste Partie');
  // Gespielt: Torverlauf einer fertigen Partie
  await pg.evaluate(()=>document.querySelector('.tudone').open=true);
  await pg.click('.tudone [data-tuwatch]'); await pg.waitForTimeout(1200);
  ok((await txt('#tourBody')).includes('Torverlauf')&&(await txt('#tourBody')).includes('Satz 1'),'Gespielte Partie: Torverlauf je Satz');
  ok(!!(await pg.$('#tourBody svg.tline')),'… mit Dominanzlinie');
  await pg.click('#tuMBack'); await pg.waitForTimeout(800);
  // Leitung trägt ein Ergebnis ein
  await asUser(H); await pg.evaluate(c=>tourOpen(c),tcode); await pg.waitForTimeout(1200);
  // Live: laufende Partie antippen → Torverlauf, wächst mit jedem Tor
  const lm=await pg.evaluate(()=>TU.d.slots.find(s=>s.state==='playing').match);
  await pg.click('[data-tuwatch="'+lm+'"] .tutbl'); await pg.waitForTimeout(1000);
  ok((await txt('#tourBody')).includes('Zurück zum Turnier'),'Laufende Partie: Live-Ansicht');
  await pg.evaluate(m=>{ const sl=__fake.DB.tournament_slots.find(s=>s.match_id===m); const t0=Date.now()-60000;
    [[1,sl.p1],[2,sl.p3]].forEach(([tm,p],i)=>__fake.DB.goals.push({match_id:m,set_no:1,seq:i+1,team:tm,scorer_id:p,scorer_position:'off',own_goal:false,t:new Date(t0+i*20000).toISOString()}));
    const ms=__fake.DB.match_sets.find(x=>x.match_id===m); ms.score1=1; ms.score2=1; __fake.persist() }, lm);
  await pg.waitForTimeout(3800);
  ok(!!(await pg.$('#tourBody svg.tline'))&&(await txt('#tourBody')).includes('1 : 1'),'… nach Toren live: Stand und Dominanzlinie');
  ok((await txt('#tourBody .tlgoals')).includes('1:1'),'… Tore je Satz aufgelistet');
  await pg.click('#tuMBack'); await pg.waitForTimeout(800);
  await pg.click('.tuslot [data-tures]'); await pg.waitForTimeout(300);
  await pg.fill('#tuS1','2'); await pg.fill('#tuS2','2'); await dlgBtn('Eintragen'); await pg.waitForTimeout(1200);
  ok((await toasts()).includes('Ergebnis eingetragen'),'Leitung trägt 2:2 ein');
  ok(await pg.evaluate(()=>TU.d.standings.some(r=>r.d===1)),'Unentschieden in der Tabelle');
  // Teilnehmer-Aktion
  await pg.evaluate(()=>document.querySelector('.tuplayers').open=true);
  ok((await pg.$$('[data-tup]')).length>=8,'Leitung sieht Teilnehmer zum Antippen');
  // TV
  await pg.click('#tuTv'); await pg.waitForTimeout(500);
  if(process.env.SHOTS){ await pg.setViewportSize({width:1280,height:720}); await pg.waitForTimeout(300); await pg.screenshot({path:'/tmp/tu_tv.png'}); await pg.setViewportSize({width:375,height:667}) }
  ok(await pg.evaluate(()=>document.querySelector('#tour').classList.contains('tv')),'Zuschauer-Ansicht (TV)');
  ok((await txt('#tourBody')).includes('Als Nächstes')&&(await txt('#tourBody')).includes('Tabelle'),'… mit Läuft, Als Nächstes, Tabelle');
  await pg.click('#tuTvOff'); await pg.waitForTimeout(300);
  // Öffentliche Liste
  await pg.evaluate(()=>{ GR.open=null; GR.sub='tour'; go('groups') }); await pg.waitForTimeout(900);
  ok((await txt('#tlres')).includes('Dienstags-DYP'),'Entdecken › Turniere listet das öffentliche Turnier');
  // Beenden → nächster Termin
  await pg.evaluate(c=>tourOpen(c),tcode); await pg.waitForTimeout(900);
  await pg.click('#tuFinish'); await pg.waitForTimeout(300); await dlgBtn('Beenden'); await pg.waitForTimeout(1200);
  ok(await pg.evaluate(()=>__fake.DB.tournament_editions.filter(e=>e.state==='signup').length)>=3,'Wöchentlich: weitere Termine geplant');
  ok((await txt('#tourBody')).includes('Anmeldung offen'),'Seite zeigt den neuen Termin');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
