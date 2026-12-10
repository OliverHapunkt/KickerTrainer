/* Browsertest: Feedback – Dialog unter Mehr, Senden, Fehlerfälle, Liste im Betrieb-Bereich (nur Admin). */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
async function open(br,{admin=false,login=true}={}){
  const ctx=await br.newContext({viewport:{width:390,height:844}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(([u,a,l])=>{try{
    if(l){localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}})); localStorage.setItem('__fakeuid', u)}
    if(a) localStorage.setItem('__fakeadmin','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, [ME,admin,login]);
  await pg.goto('http://127.0.0.1:8161/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  if(login) await pg.evaluate(()=>{__fake.DB.players.push({id:'11111111-0000-4000-8000-000000000001',user_id:'11111111-0000-4000-8000-000000000001',nickname:'Basti',kind:'account'})});
  await pg.evaluate(()=>go('settings')); await pg.waitForTimeout(900);
  return {pg,errs};
}
(async()=>{
  await new Promise(r=>srv.listen(8161,'127.0.0.1',r));
  const br=await chromium.launch();
  // 1) normales Konto: Eintrag da, Dialog, Senden
  let {pg,errs}=await open(br);
  ok(await pg.isVisible('#smFeedback'),'Eintrag „Feedback“ unter Mehr');
  ok(!(await pg.$('#fbFab')),'Kein schwebender Knopf');
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(700);
  ok(await pg.isVisible('#play .fbfoot button'),'Link unten auf der Spiel-Seite');
  await pg.evaluate(()=>go('rank')); await pg.waitForTimeout(700);
  ok(await pg.isVisible('#rank .fbfoot button'),'Link unten auf der Bilanz-Seite');
  await pg.click('#rank .fbfoot button'); await pg.waitForTimeout(300);
  ok(/Betrifft:\s*Bilanz/.test(await pg.textContent('.dsheet')),'Dialog nennt die Seite (Bilanz)');
  await pg.fill('.fbtext','Bilanz: Filter fehlt mir'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(500);
  const f0=await pg.evaluate(()=>__fake.DB.feedback||[]);
  ok(f0.length===1&&f0[0].ctx.tab==='Bilanz','Seite „Bilanz“ mitgeschickt: '+JSON.stringify(f0[0]&&f0[0].ctx.tab));
  await pg.evaluate(()=>{__fake.DB.feedback=[];__fake.persist()});
  await pg.evaluate(()=>go('settings')); await pg.waitForTimeout(500);
  ok(await pg.isVisible('#settings .fbfoot button'),'Link auch unter Mehr');
  await pg.click('#smFeedback'); await pg.waitForTimeout(300);
  ok(await pg.isVisible('.fbtext'),'Dialog mit Textfeld');
  ok((await pg.$$('.fbkinds button')).length===4,'Vier Arten');
  await pg.click('.fbkinds [data-k="fehler"]');
  ok(await pg.evaluate(()=>document.querySelector('.fbkinds .on').dataset.k)==='fehler','Art „Fehler“ gewählt');
  await pg.fill('.fbtext','abc'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(400);
  ok(await pg.isVisible('.fbtext')&&await pg.inputValue('.fbtext')==='abc','Zu kurz: Dialog kommt mit Text zurück');
  ok(await pg.evaluate(()=>document.querySelector('.fbkinds .on').dataset.k)==='fehler','…und mit gewählter Art');
  await pg.fill('.fbtext','Die Lobby hängt nach dem Start\nzweite Zeile'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(500);
  const fb=await pg.evaluate(()=>__fake.DB.feedback||[]);
  ok(fb.length===1&&fb[0].kind==='fehler'&&/zweite Zeile/.test(fb[0].body),'Feedback gespeichert');
  ok(fb[0].ctx&&fb[0].ctx.v&&fb[0].ctx.tab,'Version und Bereich mitgeschickt: '+JSON.stringify(fb[0].ctx).slice(0,80));
  ok(!(await pg.isVisible('.fbtext')),'Dialog zu');
  ok((await pg.$$eval('.toast',a=>a.map(x=>x.textContent).join('|'))).includes('Danke'),'Danke-Hinweis');
  // Serverfehler: Text bleibt erhalten
  await pg.evaluate(()=>{window.__fbFail=1});
  await pg.click('#smFeedback'); await pg.waitForTimeout(200);
  await pg.fill('.fbtext','Noch eine Idee für später'); await pg.click('.dbtns .primary'); await pg.waitForTimeout(600);
  ok(await pg.isVisible('.fbtext')&&/Noch eine Idee/.test(await pg.inputValue('.fbtext')),'Fehler vom Server: Dialog offen, Text erhalten');
  await pg.click('.dbtns [data-i="1"]'); await pg.waitForTimeout(200);
  ok(errs.length===0,'Keine Fehler (Nutzer): '+errs.join(' | ')); await pg.context().close();

  // 2) ohne Konto: Hinweis statt Dialog
  ({pg,errs}=await open(br,{login:false}));
  await pg.click('#smFeedback'); await pg.waitForTimeout(300);
  ok(!(await pg.isVisible('.fbtext'))&&/Konto/.test(await pg.textContent('.dlg')),'Ohne Konto: Hinweis auf Konto');
  await pg.context().close();

  // 3) Admin: Liste, Status, Löschen
  ({pg,errs}=await open(br,{admin:true}));
  await pg.evaluate(()=>{const D=__fake.DB; D.feedback=[
    {id:'a1',nick:'Cara',kind:'idee',body:'Heller Modus bitte',ctx:{v:'3.62.0',tab:'play',pwa:'true',screen:'390x844'},status:'neu',created_at:'2026-12-10T09:00:00Z'},
    {id:'a2',nick:'Paul',kind:'fehler',body:'QR-Scan geht nicht',ctx:{v:'3.62.0',tab:'groups'},status:'neu',created_at:'2026-12-10T08:00:00Z'},
    {id:'a3',nick:'Dani',kind:'lob',body:'Super App, danke',ctx:{},status:'erledigt',created_at:'2026-12-09T08:00:00Z'}]; __fake.persist()});
  await pg.evaluate(()=>go('settings')); await pg.waitForTimeout(300);
  await pg.evaluate(()=>{ BB.uid=null; return applySetView() }); await pg.waitForTimeout(900);
  ok(/2 neue Rückmeldungen/.test(await pg.textContent('#smBetrieb')),'Menü zeigt „2 neue Rückmeldungen“');
  await pg.click('#smBetrieb'); await pg.waitForTimeout(1200);
  let t=(await pg.textContent('#bbFb')).replace(/\s+/g,' ');
  ok(/2 neu · 3 gesamt/.test(t),'Zähler: '+t.slice(0,60));
  ok(/Heller Modus/.test(t)&&/QR-Scan/.test(t)&&!/Super App/.test(t),'Erledigte zunächst ausgeblendet');
  ok(/Cara/.test(t)&&/v3\.62\.0/.test(t),'Absender und Kontext');
  await pg.click('#bbFb [data-id="a1"] [data-fbs="erledigt"]'); await pg.waitForTimeout(600);
  t=(await pg.textContent('#bbFb')).replace(/\s+/g,' ');
  ok(/1 neu · 3 gesamt/.test(t)&&!/Heller Modus/.test(t),'Erledigt: Zähler sinkt, Eintrag weg');
  await pg.click('#bbFbAll'); await pg.waitForTimeout(300);
  t=(await pg.textContent('#bbFb')).replace(/\s+/g,' ');
  ok(/Heller Modus/.test(t)&&/Super App/.test(t),'Erledigte zeigen');
  await pg.click('#bbFb [data-id="a2"] [data-fbs="gelesen"]'); await pg.waitForTimeout(500);
  ok(/0 neu/.test((await pg.textContent('#bbFb')).replace(/\s+/g,' ')),'Gelesen zählt nicht mehr als neu');
  await pg.click('#bbFb [data-id="a3"] [data-fbdel]'); await pg.waitForTimeout(300);
  await pg.click('.dbtns .dangerbtn'); await pg.waitForTimeout(600);
  ok((await pg.evaluate(()=>__fake.DB.feedback)).length===2,'Löschen nach Rückfrage');
  await pg.screenshot({path:'/tmp/feedback-admin.png'});
  ok(errs.length===0,'Keine Fehler (Admin): '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
