/* Browsertest: Tisch beim Training und in der Statistik (v3.30).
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
  await new Promise(r=>srv.listen(8138,'127.0.0.1',r));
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
    await pg.goto('http://127.0.0.1:8138/',{waitUntil:'networkidle'});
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
  await asUser(H);
  await pg.evaluate(()=>go('home')); await pg.waitForTimeout(500);
  ok((await txt('#cTbl')).includes('Leonhart Tournament'),'Trainingsseite zeigt die Vorgabe Leonhart Tournament');
  await pg.click('#cTbl'); await pg.waitForTimeout(300);
  await pg.click('.dlg [data-t="garlando"]'); await pg.waitForTimeout(400);
  ok((await txt('#cTbl')).includes('Garlando'),'Tisch gewechselt: Garlando');
  // Standardtisch unter Mehr
  await pg.evaluate(()=>{go('settings');setView('train')}); await pg.waitForTimeout(400);
  ok((await txt('#oTblDef')).includes('Leonhart Tournament'),'Mehr: Standardtisch ist Leonhart (nicht der aktuelle)');
  await pg.click('#oTblDef'); await pg.waitForTimeout(300);
  await pg.click('.dlg [data-t="roberto"]'); await pg.waitForTimeout(400);
  ok((await txt('#oTblDef')).includes('Roberto Sport'),'Standardtisch Roberto Sport');
  await pg.evaluate(()=>go('home')); await pg.waitForTimeout(300);
  ok((await txt('#cTbl')).includes('Roberto Sport'),'Standardwechsel setzt auch den aktuellen Tisch');
  ok(await pg.evaluate(()=>JSON.parse(localStorage.getItem('kt2_settings')).tblDef.t)==='roberto','Standardtisch gespeichert');
  // Training starten: Tisch in der Einheit
  await pg.click('#cTbl'); await pg.waitForTimeout(300); await pg.click('.dlg [data-t="other"]'); await pg.waitForTimeout(300);
  await pg.fill('.dlg .dinput','Sportheim'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(400);
  await pg.click('#btnStart'); await pg.waitForTimeout(700);
  const c1=await pg.evaluate(()=>D.sessions[D.sessions.length-1].cfg);
  ok(c1.tbl==='other'&&c1.tn==='Sportheim','Einheit trägt Tisch „Anderer · Sportheim“');
  await pg.evaluate(()=>{ try{ endSession(true) }catch(e){} document.querySelectorAll('.overlay').forEach(e=>e.remove()); go('home') }); await pg.waitForTimeout(400);
  // Statistik-Filter: Daten mit zwei Tischen
  await pg.evaluate(()=>{
    const now=Date.now();
    D.sessions.length=0; D.shots.length=0;
    D.sessions.push({id:'sa',start:now-3600e3,d:'s3',cfg:{tbl:'leonhart',tn:''}},{id:'sb',start:now-1800e3,d:'s3',cfg:{tbl:'bonzini',tn:''}},{id:'sc',start:now-900e3,d:'s3',cfg:{}});
    const mk=(s,n,hit)=>{for(let i=0;i<n;i++)D.shots.push({s,t:now-3600e3+i*1000,d:'s3',k:'Snake',st:'shot',g:1,h:hit,l:1})};
    mk('sa',10,true); mk('sb',6,false); mk('sc',4,true);
    ST.tbl='all'; ST.range='all'; ST.session=null; ST.disc='all'; ST.tech='all';
    go('stats') });
  await pg.waitForTimeout(500);
  ok(!(await pg.evaluate(()=>document.querySelector('#cSTbl').classList.contains('hidden'))),'Statistik: Tisch-Filter sichtbar bei mehreren Tischen');
  const chipsT=await pg.$$eval('#cSTbl .chip',e=>e.map(x=>x.textContent));
  ok(chipsT.join('|')==='Alle Tischmodelle|Leonhart Tournament|Bonzini B90|Ohne Angabe','Filter-Chips: '+chipsT.join(' | '));
  const sel=async()=>pg.evaluate(()=>selShots(rangeWindow()).length);
  ok(await sel()===20,'Alle Tische: 20 Aktionen');
  await pg.click('#cSTbl .chip:has-text("Bonzini")'); await pg.waitForTimeout(300);
  ok(await sel()===6,'Nur Bonzini: 6 Aktionen');
  await pg.click('#cSTbl .chip:has-text("Ohne Angabe")'); await pg.waitForTimeout(300);
  ok(await sel()===4,'Ohne Angabe: 4 Aktionen (Altdaten)');
  ok((await txt('#statsBody')).includes('Bonzini')===false,'Session-Liste mit Filter „Ohne Angabe“ zeigt keine Bonzini-Einheit');
  await pg.click('#cSTbl .chip:has-text("Alle Tischmodelle")'); await pg.waitForTimeout(300);
  ok((await txt('#statsBody')).includes('Bonzini B90'),'Session-Liste nennt den Tisch der Einheit');
  // nur ein Tisch: Filter versteckt
  await pg.evaluate(()=>{ D.sessions.length=0; D.shots.length=0; D.sessions.push({id:'sz',start:Date.now(),d:'s3',cfg:{tbl:'bonzini'}}); D.shots.push({s:'sz',t:Date.now(),d:'s3',k:'Snake',st:'shot',g:1,h:true,l:1}); ST.tbl='all'; renderStats() });
  await pg.waitForTimeout(300);
  ok(await pg.evaluate(()=>document.querySelector('#cSTbl').classList.contains('hidden')),'Ein Tisch: Filter bleibt versteckt');

  ok(errs.length===0,'Keine Browser-Fehler'+(errs.length?': '+errs.slice(0,2).join(' | '):''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
