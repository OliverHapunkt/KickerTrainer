/* Browsertest v3.55: Profi-Einstellungen als Schritte, „Für alle Übungen“, Kalibrier-Hinweise, Daneben am Rand, Ansage-Schalter, Labor per ?lab=1. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8157,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844}});await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{if(!localStorage.getItem('kt2_settings')){localStorage.setItem('kt2_legal',JSON.stringify({v:'2026-12-11.2',at:'2026-12-06'}));localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true,mode:'train',lvl:'pro'}))}});
  const pg=await ctx.newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));
  await pg.goto('http://127.0.0.1:8157/',{waitUntil:'networkidle'});await pg.waitForTimeout(600);
  const st=()=>pg.evaluate(()=>[...document.querySelectorAll('.stp.open')].map(e=>e.dataset.st).join(','));
  ok(await pg.evaluate(()=>document.querySelectorAll('#cfgWrap .stp').length)===5,'Profi: fünf Schritte');
  ok(await st()==='','Profi: anfangs alles zu');
  const sb=await pg.locator('#btnStart').boundingBox();ok(sb.y+sb.height<780,'Start ohne Scrollen sichtbar');
  ok(/Ziele 1 2 3 4 5/.test(await pg.textContent('#sts2')),'Kurztext „Ziele“ zeigt die Auswahl');
  ok(await pg.isHidden('#cfgSum')&&await pg.isHidden('#btnCfg'),'Profi: keine Gesamtzeile, kein „Anpassen“');
  await pg.click('.stp[data-st="2"] .sth');ok(await st()==='2'&&await pg.isVisible('#cTS'),'Schritt öffnet sich');
  await pg.click('.stp[data-st="4"] .sth');ok(await st()==='4','nur ein Schritt offen');
  ok(await pg.isVisible('#btnPreset'),'„Als eigene Übung speichern“ bei offenem Schritt');
  await pg.click('.stp[data-st="4"] .sth');ok(await st()==='','Schritt schließt sich wieder');
  ok(await pg.isVisible('#allWrap')&&/aus/.test(await pg.textContent('#stsdet')),'Für alle Übungen: Erkennung „aus“');
  // Simple: Block ausgeblendet, solange nichts davon an ist
  await pg.evaluate(()=>{S.lvl='simple';renderHome()});ok(await pg.isHidden('#allWrap')&&await pg.isHidden('#cfgWrap'),'Simple: weder Schritte noch Erkennung');
  await pg.evaluate(()=>{S.lvl='pro';renderHome()});
  // Erkennung einschalten → Erklärung, Abbrechen lässt sie aus
  await pg.evaluate(()=>{window.detStart=async()=>true});
  await pg.evaluate(()=>$('#oMic').click());await pg.waitForTimeout(200);
  ok(/experimentell/i.test(await pg.textContent('.dlg')),'Erkennung: Erklärung beim ersten Einschalten');
  await pg.click('.dlg button:not(.primary)');await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>!S.mic&&!$('#oMic').checked),'Abbrechen: bleibt aus');
  await pg.evaluate(()=>{S.seen=null;saveS()});
  await pg.evaluate(()=>$('#oMic').click());await pg.waitForTimeout(200);await pg.click('.dlg button.primary');await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>S.mic),'Einschalten bestätigt');
  ok(/nicht kalibriert/.test(await pg.textContent('#calHint')),'Hinweis über Start: nicht kalibriert');
  await pg.evaluate(()=>{S.cal={a:.2,m:0,at:Date.now()-6*864e5};saveS();renderHome()});
  ok(/vor 6 Tagen/.test(await pg.textContent('#calHint'))&&/kalibriert vor 6 Tagen/.test(await pg.textContent('#stsdet')),'Hinweis: zuletzt vor 6 Tagen');
  await pg.evaluate(()=>{S.cal.at=Date.now();saveS();renderHome()});ok(await pg.isHidden('#calHint'),'heute kalibriert: kein Hinweis');
  await pg.click('#calHint',{trial:true}).catch(()=>{});
  await pg.evaluate(()=>{S.cal=null;saveS();renderHome()});
  await pg.click('#calGo');await pg.waitForTimeout(200);ok(await pg.isVisible('#test'),'„Kalibrieren ›“ öffnet die Testseite');
  await pg.click('#btnTestBack');await pg.waitForTimeout(200);ok(await pg.isVisible('#home'),'Zurück führt zum Training, nicht ins Menü');
  // Spracheingabe: Erklärung
  await pg.evaluate(()=>$('#oVoiceIn').click());await pg.waitForTimeout(200);
  ok(/Beta/.test(await pg.textContent('.dlg'))&&/zuverlässig/.test(await pg.textContent('.dlg')),'Spracheingabe: Erklärung mit Hinweis');
  await pg.click('.dlg button:not(.primary)');await pg.waitForTimeout(150);ok(await pg.evaluate(()=>!S.voiceIn),'Spracheingabe bleibt aus');
  // Start ohne Kalibrierung: einmalige Frage
  await pg.evaluate(()=>{S.cfg.scoring='exact';S.cfg.ready='tap';S.cfg.tS=[1,2,3,4,5];saveS();renderHome()});
  await pg.click('#btnStart');await pg.waitForTimeout(250);ok(/kalibrieren\?/.test(await pg.textContent('.dlg h3')),'Start: Frage nach Kalibrierung');
  await pg.click('.dlg button:not(.primary)');await pg.waitForTimeout(1300);
  ok(await pg.isVisible('#train'),'„Ohne starten“ startet');
  await pg.click('#readyBtn');await pg.waitForTimeout(800);
  ok(await pg.isVisible('#btnMissL')&&await pg.isVisible('#btnMissR'),'Genau: Daneben links/rechts sichtbar');
  const L=await pg.locator('#btnMissL').boundingBox(),S1=await pg.locator('#segs>:first-child').boundingBox(),S5=await pg.locator('#segs>:last-child').boundingBox(),Rr=await pg.locator('#btnMissR').boundingBox();
  ok(L.x<S1.x&&Rr.x>S5.x&&Math.abs(L.y-S1.y)<30,'links neben Segment 1, rechts neben Segment 5');
  await pg.click('#btnMissR');await pg.waitForTimeout(150);
  ok(await pg.evaluate(()=>{const e=R.entries.at(-1);return e.md==='r'&&e.h===false}),'Randstreifen rechts zählt „rechts daneben“');
  await pg.click('#tVoice');ok(await pg.evaluate(()=>S.voiceOut===false),'Ansage im Lauf ausgeschaltet');
  await pg.click('#tVoice');ok(await pg.evaluate(()=>S.voiceOut===true),'und wieder an');
  // Korrekturquote → Hinweis im Ergebnis
  await pg.evaluate(()=>{for(let i=0;i<10;i++){const e={s:R.id,t:Date.now(),d:R.cfg.d,st:'shot',k:'x',g:1,l:1,h:true,auto:true};if(i<5)e.fix=true;R.entries.push(e);D.shots.push(e)}});
  await pg.click('#btnEnd');await pg.waitForTimeout(400);
  if(await pg.isVisible('.dlg'))await pg.click('.dlg button.primary');await pg.waitForTimeout(400);
  ok(/Erkennung ungenau/.test(await pg.textContent('#summaryBody'))&&/5 von 10/.test(await pg.textContent('#summaryBody')),'Ergebnis: Hinweis bei vielen korrigierten Auto-Treffern');
  // Mehr: keine Erkennungs- und Sprachkarte mehr
  ok(await pg.evaluate(()=>!document.querySelector('#settings #oMic')&&!document.querySelector('#settings #oVoiceOut')),'Mehr: Erkennung und Sprache entfernt');
  // v3.56: Simple – Schalter statt „Für alle Übungen“, Erkennungsart, Segment-Grafik, Infotexte
  await pg.click('#sumHome');await pg.waitForTimeout(300);
  await pg.evaluate(()=>{S.lvl='simple';S.mic=false;renderHome()});
  ok(await pg.isVisible('#simpleDet')&&await pg.isHidden('#allWrap')&&await pg.isHidden('#btnCalS'),'Simple: nur Schalter Schusserkennung, kein Ansage/Sprache-Block, kein Kalibrieren solange aus');
  await pg.evaluate(()=>{window.detStart=async()=>true;S.seen={mic:1,calAsk:1};$('#oMicS').click()});await pg.waitForTimeout(250);
  ok(await pg.evaluate(()=>S.mic)&&await pg.isVisible('#btnCalS')&&await pg.isHidden('#calHint'),'Simple: Schalter an → „Kalibrieren & testen“, keine doppelte Hinweiszeile');
  await pg.click('#btnCalS');await pg.waitForTimeout(200);ok(await pg.isVisible('#test'),'Simple: Kalibrieren öffnet die Testseite');
  await pg.click('#btnTestBack');await pg.waitForTimeout(200);
  await pg.evaluate(()=>{S.lvl='pro';S.det='motion';cfgStep='det';renderHome()});
  ok(JSON.stringify(await pg.evaluate(()=>[...document.querySelectorAll('#cDet .chip')].map(c=>c.textContent)))===JSON.stringify(['Nur Ton','Ton + Erschütterung']),'Erkennungsart: nur „Nur Ton“ und „Ton + Erschütterung“');
  ok(await pg.evaluate(()=>!document.querySelector('#cWindow')),'Reaktionsfenster-Regler entfernt');
  await pg.evaluate(()=>{S.cfg.order='mix';cfgStep='3';renderHome()});
  const hs=[];for(const o of ['mix','series','weak']){await pg.evaluate(o=>{S.cfg.order=o;renderHome()},o);hs.push(await pg.textContent('#hOrder'))}
  ok(hs.every(x=>x.length>20)&&new Set(hs).size===3,'Ablauf: je Reihenfolge ein eigener Infotext');
  ok(await pg.evaluate(()=>![...document.querySelectorAll('.stp.open .chip')].some(e=>e.offsetParent&&e.scrollWidth>e.clientWidth+1)),'Ablauf: keine abgeschnittenen Auswahlfelder');
  await pg.evaluate(()=>{cfgStep='2';renderHome()});await pg.click('#wTS [data-tip-k="segs"]');await pg.waitForTimeout(200);
  ok(await pg.isVisible('.dlg svg')&&/links/.test(await pg.textContent('.dlg svg'))&&/rechts/.test(await pg.textContent('.dlg svg'))&&/Tor/.test(await pg.textContent('.dlg svg')),'Segment-Info: Grafik mit Tor, 1–5, links/rechts daneben');
  await pg.click('.dlg button');
  // Labor
  const p2=await ctx.newPage();await p2.goto('http://127.0.0.1:8157/');ok(await p2.evaluate(()=>KT_LAB===false),'Labor standardmäßig aus');
  await p2.goto('http://127.0.0.1:8157/?lab=1');await p2.goto('http://127.0.0.1:8157/');ok(await p2.evaluate(()=>KT_LAB===true),'?lab=1 schaltet es auf diesem Gerät frei');
  await p2.goto('http://127.0.0.1:8157/?lab=0');ok(await p2.evaluate(()=>KT_LAB===false),'?lab=0 schaltet es ab');
  ok(!errs.length,'keine JS-Fehler '+errs.join(' | '));
  await br.close();srv.close();console.log(fails?fails+' FEHLER':'alles ok');process.exit(fails?1:0);
})();
