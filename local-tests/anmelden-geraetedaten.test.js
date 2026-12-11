/* Browsertest: Anmelden mit Gerätedaten (v3.73) – zusammenführen, Gerätedaten löschen oder wieder abmelden. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8195,'127.0.0.1',r));
  const br=await chromium.launch(); const ctx=await br.newContext({viewport:{width:390,height:844}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  await pg.addInitScript(()=>{try{localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true}))}catch(e){}});
  await pg.goto('http://127.0.0.1:8195/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  const setup=(uid,mail,n)=>pg.evaluate(([uid,mail,n])=>{
    D={v:2,sessions:[],shots:Array.from({length:n},(_,i)=>({s:'s'+i,t:1,st:1,r:1}))}; save(LS_DATA,D);
    SY=SY0(); SY.uid=uid; SY.email=mail; saveSY(); CL.user=null;
    window.__ad=adopt({id:'new-uid',email:'neu@x.de'}); return 1},[uid,mail,n]);
  const dlgT=async()=>(await pg.textContent('.overlay.dlg .dsheet').catch(()=>'')).replace(/\s+/g,' ');
  const btns=()=>pg.$$eval('.overlay.dlg .dbtns button',a=>a.map(b=>b.textContent.trim()));
  const state=()=>pg.evaluate(async()=>{await window.__ad.catch(()=>{});return {n:D.shots.length,ls:JSON.parse(localStorage.getItem('kt2_data')).shots.length,uid:SY.uid,user:!!CL.user}});
  const click=t=>pg.click('.overlay.dlg .dbtns button:has-text("'+t+'")');

  // 1) Daten eines anderen Kontos auf dem Gerät
  await setup('alt-uid','alt@x.de',3); await pg.waitForTimeout(400);
  let t=await dlgT(), b=await btns();
  ok(/Anderes Konto/.test(t)&&/alt@x\.de/.test(t)&&/3 Einträge/.test(t),'Rückfrage nennt das andere Konto und die Zahl der Einträge');
  ok(b.length===3&&b[0]==='Zusammenführen'&&b[1]==='Gerätedaten löschen'&&b[2]==='Wieder abmelden','Drei Wege: Zusammenführen, Gerätedaten löschen, Wieder abmelden');
  await pg.screenshot({path:'/tmp/anmelden-3wege.png'});
  await click('Zusammenführen'); await pg.waitForTimeout(300);
  let st=await state();
  ok(st.n===3&&st.uid==='new-uid','Zusammenführen: Daten bleiben, Gerät gehört dem neuen Konto');

  await setup('alt-uid','alt@x.de',3); await pg.waitForTimeout(400);
  await click('Gerätedaten löschen'); await pg.waitForTimeout(300);
  t=await dlgT();
  ok(/Gerätedaten löschen\?/.test(t)&&/3 Einträge/.test(t)&&/alt@x\.de/.test(t)&&/geht verloren/.test(t),'Löschen: zweite Rückfrage mit den Folgen');
  await click('Zurück'); await pg.waitForTimeout(300);
  st=await state();
  ok(st.n===3&&st.user===false&&st.uid==='alt-uid','Zurück: nichts gelöscht, wieder abgemeldet');

  await setup('alt-uid','alt@x.de',3); await pg.waitForTimeout(400);
  await click('Gerätedaten löschen'); await pg.waitForTimeout(300); await click('Löschen'); await pg.waitForTimeout(500);
  st=await state();
  ok(st.n===0&&st.ls===0&&st.uid==='new-uid','Löschen: Gerät leer (auch im Speicher), Konto verknüpft');

  await setup('alt-uid','alt@x.de',3); await pg.waitForTimeout(400);
  await click('Wieder abmelden'); await pg.waitForTimeout(300);
  st=await state();
  ok(st.n===3&&st.uid==='alt-uid'&&st.user===false,'Wieder abmelden: nichts verändert');

  // 2) Gerätedaten ohne Konto
  await setup(null,null,2); await pg.waitForTimeout(400);
  t=await dlgT(); b=await btns();
  ok(/Daten übernehmen/.test(t)&&/2 Einträge/.test(t)&&b[0]==='Übernehmen'&&b[1]==='Gerätedaten löschen','Ohne Konto: „Übernehmen“ oder „Gerätedaten löschen“');
  await click('Gerätedaten löschen'); await pg.waitForTimeout(300);
  ok(!/geht verloren/.test(await dlgT())&&/2 Einträge auf diesem Gerät werden gelöscht/.test(await dlgT()),'Löschen ohne altes Konto: Hinweis ohne „anderes Konto“');
  await click('Löschen'); await pg.waitForTimeout(500);
  st=await state(); ok(st.n===0&&st.uid==='new-uid','… Gerät leer, neues Konto');

  // 3) anderes Konto, aber nichts auf dem Gerät: keine Rückfrage
  await setup('alt-uid','alt@x.de',0); await pg.waitForTimeout(500);
  ok(!(await pg.$('.overlay.dlg'))&&(await state()).uid==='new-uid','Leeres Gerät: keine Rückfrage, Konto wechselt');

  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
