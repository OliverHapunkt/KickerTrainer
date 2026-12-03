/* Browsertest: Zustimmungsfenster (Datenschutz + Nutzungsregeln) vor Konto, Version, Abmelden.
   Kopf aus spiel-detail übernommen; Beschreibung dort:
   - Antippen eines beendeten Spiels in „Letzte Spiele“ zeigt Ergebnis, Torverlauf, Eckdaten – ohne Lobby-Knöpfe
   - Zurück führt dahin, wo man herkam
   - offene Bestätigung: Banner oben auf jedem Reiter, Antippen öffnet das Spiel, nach Bestätigung weg */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001', OPP='22222222-0000-4000-8000-000000000002';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8148,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript(()=>{try{localStorage.setItem('__nolegal','1')}catch(e){}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(([u])=>{try{
    localStorage.setItem('__fakeuid', u);
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, [ME]);
  await pg.goto('http://127.0.0.1:8148/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  const dlgText=()=>pg.evaluate(()=>{const d=document.querySelector('.dlg');return d?d.textContent:''});
  const hidden=id=>pg.evaluate(i=>document.querySelector(i).classList.contains('hidden'),id);
  const LV=await pg.evaluate(()=>LEGAL_VER);
  const legalLS=()=>pg.evaluate(()=>{try{return JSON.parse(localStorage.getItem('kt2_legal')||'null')}catch(e){return null}});

  // A) Neues Konto mit Code: erst das Fenster, mit Haken geht es weiter
  await pg.evaluate(()=>{go('settings')}); await pg.waitForTimeout(300);
  await pg.evaluate(()=>document.querySelector('#acCodeNew').click()); await pg.waitForTimeout(300);
  let t=await dlgText();
  await pg.screenshot({path:'/tmp/gate.png'});
  ok(/Bevor es losgeht/.test(t)&&/Datenschutz/.test(t)&&/Nutzungsregeln/.test(t)&&/Impressum/.test(t),'Fenster mit Kurzfassung und Links');
  ok(/mindestens 16/.test(t),'Altersbestätigung steht im Fenster');
  ok(await hidden('#acCNew'),'Dahinter geht es noch nicht weiter');
  ok(await pg.evaluate(()=>document.querySelector('.dlg [data-i="0"]').disabled),'Zustimmen gesperrt ohne Haken');
  await pg.evaluate(()=>{document.querySelector('#lgDs').click()}); await pg.waitForTimeout(100);
  ok(await pg.evaluate(()=>document.querySelector('.dlg [data-i="0"]').disabled),'Ein Haken reicht nicht');
  await pg.evaluate(()=>{document.querySelector('#lgNr').click()}); await pg.waitForTimeout(100);
  ok(!(await pg.evaluate(()=>document.querySelector('.dlg [data-i="0"]').disabled)),'Beide Haken: Zustimmen frei');
  await pg.evaluate(()=>document.querySelector('.dlg [data-i="0"]').click()); await pg.waitForTimeout(400);
  ok(!(await hidden('#acCNew')),'Nach Zustimmung geht es weiter (Konto anlegen)');
  let l=await legalLS(); ok(l&&l.v===LV&&!!l.at,'Version und Zeit lokal gespeichert: '+JSON.stringify(l));
  // zweiter Einstieg: kein Fenster mehr
  await pg.evaluate(()=>{acStep('out')}); await pg.waitForTimeout(100);
  await pg.evaluate(()=>document.querySelector('#acCodeLogin').click()); await pg.waitForTimeout(300);
  ok(!(await pg.$('.dlg'))&&!(await hidden('#acCLogin')),'Bei erteilter Zustimmung kein erneutes Fenster');

  // B) Abbrechen: nichts geht weiter
  await pg.evaluate(()=>{localStorage.removeItem('kt2_legal');acStep('out')}); await pg.waitForTimeout(100);
  await pg.evaluate(()=>document.querySelector('#acStart').click()); await pg.waitForTimeout(300);
  ok(/Bevor es losgeht/.test(await dlgText()),'E-Mail-Weg: auch hier das Fenster');
  await pg.evaluate(()=>document.querySelector('.dlg [data-i="1"]').click()); await pg.waitForTimeout(300);
  ok(await hidden('#acMail')&&!(await pg.$('.dlg')),'Abbrechen: E-Mail-Anmeldung bleibt zu');
  ok(await legalLS()===null,'Abbrechen speichert nichts');

  // C) Schon angemeldet, aber keine Zustimmung: Fenster beim Start; Zustimmen → Nachweis ans Konto
  await pg.evaluate(([u])=>{localStorage.removeItem('kt2_legal');localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token',JSON.stringify({user:{id:u}}))},[ME]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(2500);
  t=await dlgText();
  ok(/Bevor es losgeht/.test(t)&&/Abmelden/.test(t)&&!/Abbrechen/.test(t),'Angemeldet ohne Zustimmung: Zustimmen oder Abmelden');
  await pg.evaluate(()=>{document.querySelector('#lgDs').click();document.querySelector('#lgNr').click()}); await pg.waitForTimeout(100);
  await pg.evaluate(()=>document.querySelector('.dlg [data-i="0"]').click()); await pg.waitForTimeout(900);
  ok(!(await pg.$('.dlg')),'Fenster zu nach Zustimmung');
  const sent=await pg.evaluate(()=>window.__fake.legal||[]);
  ok(sent.length===1&&sent[0]===LV,'Nachweis ging per accept_legal ans Konto: '+JSON.stringify(sent));
  ok((await pg.evaluate(()=>JSON.parse(localStorage.getItem('kt2_sync')||'{}').legal))===LV,'Gesendet-Merker gesetzt');

  // D) Wieder ohne Zustimmung, diesmal Abmelden
  await pg.evaluate(()=>{localStorage.removeItem('kt2_legal')});
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(2500);
  ok(/Bevor es losgeht/.test(await dlgText()),'Erneut Fenster');
  await pg.evaluate(()=>document.querySelector('.dlg [data-i="1"]').click()); await pg.waitForTimeout(900);
  ok(await pg.evaluate(()=>localStorage.getItem('sb-ihbyurdtfjwhpladpmwz-auth-token'))===null,'Abmelden entfernt die Anmeldung');
  ok(await legalLS()===null,'Ohne Zustimmung nichts gespeichert');

  // E) Üben ohne Konto: nie ein Fenster
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(2500);
  ok(!(await pg.$('.dlg')),'Ohne Konto beim Start kein Fenster');

  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
