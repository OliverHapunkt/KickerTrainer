/* Browsertest: Ort der Gruppe (v3.71) – Admin trägt den Ort einmal ein, Tische übernehmen ihn (auf Wunsch / automatisch). */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001', G='99990000-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8194,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844},geolocation:{latitude:48.41,longitude:9.98},permissions:['geolocation']});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(u=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u); localStorage.setItem('__newstart','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, ME);
  await pg.goto('http://127.0.0.1:8194/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([a,g])=>{const D=__fake.DB;
    D.players.push({id:a,user_id:a,nickname:'Oli',kind:'account'});
    D.groups.push({id:g,name:'Büro',invite_code:'ABCD2345'}); D.group_members.push({group_id:g,player_id:a,role:'owner'});
    D.kicker_tables=[{id:'t1',name:'Keller',code:'TQ000001',group_id:g,model:'leonhart',created_by:a,locked:false},
                     {id:'t2',name:'Kantine',code:'TQ000002',group_id:g,model:'leonhart',created_by:a,locked:false,place:{name:'Eigene Halle',city:'Neu-Ulm',lat:48.39,lon:10.01}}]; __fake.persist()},[ME,G]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(700);
  await pg.click('[data-gid]'); await pg.waitForTimeout(800);
  const tb=n=>pg.evaluate(n=>{const t=__fake.DB.kicker_tables.find(x=>x.name===n);return {p:t.place,f:!!t.place_from_group,l:!!t.listed}},'');
  const T=n=>pg.evaluate(n=>{const t=__fake.DB.kicker_tables.find(x=>x.name===n);return {p:t.place&&t.place.name,f:!!t.place_from_group,l:!!t.listed}},n);

  // Karte ohne Ort
  let t=(await pg.textContent('#groupsBody')).replace(/\s+/g,' ');
  ok(/Ort der Gruppe/.test(t)&&/Noch kein Ort/.test(t),'Karte „Ort der Gruppe“: noch kein Ort');
  ok(await pg.isVisible('#grLocEdit')&&!(await pg.$('#grLocDel')),'Admin: „Ort festlegen“, kein „Entfernen“');
  await pg.click('#grLocEdit'); await pg.waitForTimeout(300);
  ok(/100 m/.test(await pg.textContent('.dsheet'))&&/je Tisch/.test(await pg.textContent('.dsheet')),'Dialog nennt Rundung und „Auffindbarkeit je Tisch“');
  await pg.fill('#glName','Vereinsheim'); await pg.fill('#glCity','Ulm');
  await pg.click('#glGeo'); await pg.waitForTimeout(500);
  ok(/Standort gesetzt \(48\.410, 9\.980\)/.test(await pg.textContent('.tpgeot')),'Standort per Knopf, 3 Stellen');
  await pg.click('.dbtns .primary'); await pg.waitForTimeout(900);
  const gp=await pg.evaluate(()=>__fake.groupPlace);
  ok(gp&&gp.p_name==='Vereinsheim'&&gp.p_city==='Ulm'&&Math.abs(gp.p_lat-48.41)<1e-6,'group_set_place mit Name, Stadt, Standort');
  t=(await pg.textContent('#groupsBody')).replace(/\s+/g,' ');
  ok(/Vereinsheim, Ulm/.test(t)&&/Standort gesetzt/.test(t)&&await pg.isVisible('#grLocDel'),'Karte zeigt den Ort, „Entfernen“ da');
  let k=await T('Keller'), c=await T('Kantine');
  ok(k.f&&k.p==='Vereinsheim','Keller (ohne eigenen Ort) hat den Gruppen-Ort übernommen');
  ok(!c.f&&c.p==='Eigene Halle','Kantine mit eigenem Ort bleibt unberührt');

  // Kantine übernimmt per Haken
  await pg.click('.tqrow:has-text("Kantine")'); await pg.waitForTimeout(600);
  await pg.click('.tsview [data-ts="tab"][data-v="table"]'); await pg.waitForTimeout(200);
  await pg.click('.tsview [data-ts="act"][data-v="place"]'); await pg.waitForTimeout(300);
  ok(await pg.isVisible('#tpFG')&&!(await pg.isChecked('#tpFG')),'Haken „Ort der Gruppe übernehmen“ ist da, zunächst aus');
  ok(/Vereinsheim, Ulm/.test(await pg.textContent('.dsheet')),'Haken nennt den Gruppen-Ort');
  ok(await pg.inputValue('#tpName')==='Eigene Halle'&&!(await pg.isDisabled('#tpName')),'Felder zeigen den eigenen Ort, bearbeitbar');
  await pg.check('#tpFG'); await pg.waitForTimeout(150);
  ok(await pg.inputValue('#tpName')==='Vereinsheim'&&await pg.inputValue('#tpCity')==='Ulm'&&await pg.isDisabled('#tpName')&&await pg.isDisabled('#tpGeo'),'Mit Haken: Gruppen-Werte, Felder gesperrt');
  await pg.uncheck('#tpFG'); await pg.waitForTimeout(150);
  ok(await pg.inputValue('#tpName')==='Eigene Halle'&&!(await pg.isDisabled('#tpName')),'Haken weg: eigener Ort kommt zurück');
  await pg.check('#tpFG'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(800);
  const pl=await pg.evaluate(()=>__fake.place);
  ok(pl&&pl.p_from_group===true,'table_set_place mit p_from_group');
  c=await T('Kantine'); ok(c.f&&c.p==='Vereinsheim','Kantine hat jetzt den Gruppen-Ort');
  await pg.keyboard.press('Escape').catch(()=>{});
  await pg.click('.tsview [data-ts="back"]').catch(()=>{}); await pg.waitForTimeout(300);

  // Ändern der Gruppe zieht die Tische nach
  await pg.click('#grLocEdit'); await pg.waitForTimeout(300);
  await pg.fill('#glName','Neues Heim'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(900);
  k=await T('Keller'); c=await T('Kantine');
  ok(k.p==='Neues Heim'&&c.p==='Neues Heim','Ort der Gruppe geändert: beide Tische ziehen nach');

  // Entfernen
  await pg.click('#grLocDel'); await pg.waitForTimeout(300);
  ok(/nicht mehr auffindbar/.test(await pg.textContent('.dsheet')),'Entfernen warnt vor den Folgen');
  await pg.click('.dbtns .dangerbtn'); await pg.waitForTimeout(900);
  k=await T('Keller');
  ok(k.p===null||k.p===undefined,'Ort entfernt: Tische folgen (kein Ort)');
  ok(/Noch kein Ort/.test(await pg.textContent('#groupsBody')),'Karte wieder leer');

  // Mitglied ohne Adminrechte: nur ansehen
  await pg.evaluate(([g])=>{__fake.DB.groups.find(x=>x.id===g).loc={name:'Vereinsheim',city:'Ulm',lat:48.41,lon:9.98}; __fake.DB.group_members[0].role='member'; __fake.persist()},[G]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(700);
  await pg.click('[data-gid]'); await pg.waitForTimeout(800);
  t=(await pg.textContent('#groupsBody')).replace(/\s+/g,' ');
  ok(/Ort der Gruppe/.test(t)&&/Vereinsheim, Ulm/.test(t)&&!(await pg.$('#grLocEdit')),'Mitglied sieht den Ort, aber keine Bearbeiten-Knöpfe');

  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
