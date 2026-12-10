/* Browsertest: Gruppen finden (v3.68) – Opt-in, Liste, Anfrage, Aufnehmen/Ablehnen.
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
      C='33333333-0000-4000-8000-000000000003', D='44444444-0000-4000-8000-000000000004';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};

(async()=>{
  await new Promise(r=>srv.listen(8190,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8190/',{waitUntil:'networkidle'});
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
  const dlgOk=async(v)=>{ if(v!==undefined){ await pg.fill('.dlg .dinput',v) } await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700) };
  const toGroups=async()=>{ await pg.evaluate(()=>{GR.open=null;GR.list=null;GR.detail=null;go('groups')}); await pg.waitForTimeout(900) };
  const G=()=>pg.evaluate(()=>window.__fake.DB.groups.slice());

  // --- Hanna legt Gruppe an, macht sie auffindbar ---
  await asUser(H); await setNick('Hanna');
  await toGroups();
  await pg.click('#grNew'); await pg.waitForTimeout(300); await dlgOk('Kickerfreunde');
  ok((await txt('#groupsBody')).includes('Auffindbarkeit') && (await txt('#groupsBody')).includes('nur mit dem Einladungscode'),'Admin sieht „Auffindbarkeit“, Standard aus');
  await pg.click('#grFindOn'); await pg.waitForTimeout(300);
  ok((await pg.textContent('.dlg')).includes('Name, Ort und Mitgliederzahl'),'Dialog nennt, was sichtbar wird');
  await dlgOk('Köln'); await pg.waitForTimeout(500);
  ok((await G())[0].discoverable===true && (await G())[0].place==='Köln','Gruppe auffindbar, Ort Köln');
  ok((await txt('#groupsBody')).includes('Die Gruppe ist auffindbar (Köln)'),'Detail zeigt den Zustand');

  // --- Basti findet und fragt an ---
  await asUser(B); await setNick('Basti');
  await toGroups();
  ok(!!(await pg.$('#grFindCard')),'Karte „Gruppen finden“ in der Gruppenliste');
  await pg.screenshot({path:'/tmp/gr_finden.png'});
  ok((await txt('#grFres')).includes('Kickerfreunde') && (await txt('#grFres')).includes('Köln') && (await txt('#grFres')).includes('1 Mitglied'),'Liste zeigt Name, Ort, Mitgliederzahl');
  ok(!(await txt('#grFres')).includes(await pg.evaluate(()=>window.__fake.DB.groups[0].invite_code)),'… ohne Einladungscode');
  await pg.fill('#grFq','xyz'); await pg.waitForTimeout(900);
  ok((await txt('#grFres')).includes('Keine Gruppe gefunden'),'Suche ohne Treffer');
  await pg.fill('#grFq','köln'); await pg.waitForTimeout(900);
  ok((await txt('#grFres')).includes('Kickerfreunde'),'Suche nach Ort findet sie');
  await pg.click('[data-greq]'); await pg.waitForTimeout(300);
  ok((await pg.textContent('.dlg')).includes('Nickname') && (await pg.textContent('.dlg')).includes('bestätigt'),'Anfrage-Dialog erklärt Ablauf');
  await dlgOk(); await pg.waitForTimeout(500);
  ok((await txt('#grFres')).includes('angefragt') && !!(await pg.$('[data-gcancel]')),'Zeile zeigt „angefragt“ und Zurückziehen');
  ok(await pg.evaluate(()=>window.__fake.DB.group_members.length)===1,'Noch kein Mitglied');

  // --- Hanna sieht die Anfrage, lehnt ab ---
  await asUser(H); await toGroups();
  ok((await txt('#groupsBody')).includes('1 Anfrage'),'Gruppenliste weist auf die Anfrage hin');
  await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  ok((await txt('#groupsBody')).includes('Anfragen (1)') && (await txt('#groupsBody')).includes('Basti'),'Detail: Anfrage von Basti');
  await pg.click('[data-gans][data-ok="0"]'); await pg.waitForTimeout(900);
  ok((await toasts()).includes('Abgelehnt'),'Ablehnen: Hinweis');
  ok(!(await txt('#groupsBody')).includes('Anfragen (1)'),'Anfrage verschwindet');

  // --- Basti: nach 1. Ablehnung sofort wieder, nach der 3. gesperrt, nach 8 Tagen wieder möglich ---
  await asUser(B); await toGroups();
  ok(!!(await pg.$('[data-greq]')) && !(await txt('#grFres')).includes('abgelehnt'),'Nach 1. Ablehnung: Anfragen-Knopf bleibt');
  for(let i=0;i<2;i++){
    await pg.click('[data-greq]'); await pg.waitForTimeout(300); await dlgOk(); await pg.waitForTimeout(500);
    await asUser(H); await toGroups(); await pg.click('[data-gid]'); await pg.waitForTimeout(900);
    await pg.click('[data-gans][data-ok="0"]'); await pg.waitForTimeout(900);
    await asUser(B); await toGroups();
  }
  ok((await txt('#grFres')).includes('abgelehnt') && !(await pg.$('[data-greq]')),'Nach der 3. Ablehnung: „abgelehnt“, kein Anfragen-Knopf');
  await pg.evaluate(()=>{ window.__fake.DB.group_requests.forEach(r=>r.declined_at=Date.now()-8*864e5) });
  await pg.evaluate(()=>{ GRF.res=null; return grFindLoad() }); await pg.waitForTimeout(500);
  await pg.click('[data-greq]'); await pg.waitForTimeout(300); await dlgOk(); await pg.waitForTimeout(500);
  ok((await txt('#grFres')).includes('angefragt'),'Neue Anfrage nach 8 Tagen');
  await asUser(H); await toGroups(); await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  await pg.click('[data-gans][data-ok="1"]'); await pg.waitForTimeout(900);
  ok((await txt('#groupsBody')).includes('Mitglieder (2)'),'Hanna nimmt auf: 2 Mitglieder');
  await asUser(B); await toGroups();
  ok((await txt('#groupsBody')).includes('Meine Gruppen') && (await txt('#groupsBody')).includes('Kickerfreunde'),'Basti sieht die Gruppe unter „Meine Gruppen“');
  await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  ok(await pg.$('#grFindOn')===null && await pg.$('#grFindOff')===null,'Mitglied ohne Admin-Rolle sieht keine Auffindbarkeits-Einstellung');

  // --- Hanna schaltet aus: Dritte findet nichts ---
  await asUser(H); await toGroups(); await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  await pg.click('#grFindOff'); await pg.waitForTimeout(800);
  ok((await G())[0].discoverable===false,'Auffindbarkeit aus');
  await asUser(C); await setNick('Cara'); await toGroups();
  ok((await txt('#grFres')).includes('Noch keine Gruppe auffindbar'),'Cara findet nichts mehr');

  ok(errs.length===0,'Keine Konsolenfehler'+(errs.length?': '+errs.slice(0,3).join(' || '):''));
  await br.close(); srv.close();
  console.log(fails?('\n'+fails+' FEHLER'):'\nalle grün'); process.exit(fails?1:0);
})();
