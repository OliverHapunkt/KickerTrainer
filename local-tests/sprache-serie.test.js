/* Sprachansage und Spracheingabe wechseln sich ab; Mikrofon-Wiederbelebung; Serienlänge (v3.31) – mit Attrappen für Sprache und Mikrofon. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8140,'127.0.0.1',r));
  const br=await chromium.launch(); const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript(()=>{
    localStorage.setItem('kt2_settings',JSON.stringify({onb:true,pwa:true,voiceOut:true,voiceIn:true}));
    window.__ev=[];
    class SRm{ constructor(){window.__sr=this} start(){window.__ev.push('rec.start')} abort(){window.__ev.push('rec.abort'); setTimeout(()=>this.onend&&this.onend(),10)} stop(){window.__ev.push('rec.stop')} }
    window.SpeechRecognition=SRm; window.webkitSpeechRecognition=SRm;
    window.__utter=[];
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speaking:false,pending:false,getVoices:()=>[],cancel(){},
      speak(u){window.__ev.push('tts.speak'); window.__utter.push(u); if(!window.__noEnd) setTimeout(()=>{u.onend&&u.onend()},150)}}});
    window.SpeechSynthesisUtterance=function(t){this.text=t};
  });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push(e.message));
  await pg.goto('http://127.0.0.1:8140/',{waitUntil:'networkidle'}); await pg.waitForTimeout(500);
  await pg.evaluate(()=>{document.querySelectorAll('.overlay').forEach(e=>e.remove())});

  console.log('== Ansage und Spracheingabe im Wechsel ==');
  await pg.evaluate(()=>{ S.voiceOut=true; S.voiceIn=true; window.__ev.length=0; recStart() });
  ok(await pg.evaluate(()=>window.__ev.includes('rec.start')),'Spracheingabe läuft');
  await pg.evaluate(()=>{ window.__ev.length=0; speak('Wall eins') });
  let ev=await pg.evaluate(()=>window.__ev.slice());
  ok(ev[0]==='rec.abort'&&ev[1]==='tts.speak','Vor der Ansage wird die Erkennung angehalten ('+ev.join(',')+')');
  await pg.waitForTimeout(100);
  ok(!(await pg.evaluate(()=>window.__ev.includes('rec.start'))),'Während der Ansage wird nicht neu gestartet (auch nicht über onend)');
  await pg.waitForTimeout(900);
  ev=await pg.evaluate(()=>window.__ev.slice());
  ok(ev.filter(x=>x==='rec.start').length===1,'Nach der Ansage startet die Erkennung genau einmal neu ('+ev.join(',')+')');
  ok(await pg.evaluate(()=>rec.hold===false),'Pause ist aufgehoben');

  console.log('== Zwei Ansagen kurz hintereinander ==');
  await pg.evaluate(()=>{ window.__ev.length=0; speak('Wall'); speak('Lane') });
  await pg.waitForTimeout(1200);
  ev=await pg.evaluate(()=>window.__ev.slice());
  ok(ev.filter(x=>x==='rec.start').length===1,'Nur ein Neustart nach der letzten Ansage ('+ev.join(',')+')');

  console.log('== iOS meldet das Ende der Ansage nicht ==');
  await pg.evaluate(()=>{ window.__noEnd=true; window.__ev.length=0; speak('Wall') });
  await pg.waitForTimeout(1200);
  ok(!(await pg.evaluate(()=>window.__ev.includes('rec.start'))),'Vor dem Notfall-Timer noch keine Wiederaufnahme');
  await pg.waitForTimeout(2600);
  ok(await pg.evaluate(()=>window.__ev.includes('rec.start')),'Notfall-Timer startet die Erkennung trotzdem neu');
  await pg.evaluate(()=>{ window.__noEnd=false });

  console.log('== Ohne Spracheingabe bleibt alles wie vorher ==');
  await pg.evaluate(()=>{ recStop(); window.__ev.length=0; speak('Lane') });
  await pg.waitForTimeout(700);
  ev=await pg.evaluate(()=>window.__ev.slice());
  ok(!ev.includes('rec.abort')&&!ev.includes('rec.start')&&ev.includes('tts.speak'),'Nur Ansage, keine Erkennung angefasst ('+ev.join(',')+')');

  console.log('== Mikrofon nach der Ansage wieder öffnen ==');
  await pg.evaluate(()=>{
    window.__mic=0; S.mic=true; S.det='audio';
    mic.on=true; mic.reviving=false; mic.stream={getAudioTracks:()=>[{readyState:'live',muted:true}],getTracks:()=>[]};
    window.micStart=async()=>{window.__mic++; mic.on=true; mic.stream={getAudioTracks:()=>[{readyState:'live',muted:false}],getTracks:()=>[]}; return true};
    speak('Wall');
  });
  await pg.waitForTimeout(2900);
  ok(await pg.evaluate(()=>window.__mic)===1,'Stummes Mikrofon wird nach ca. 2 s neu geöffnet');
  await pg.evaluate(()=>{ window.__mic=0; speak('Lane') });
  await pg.waitForTimeout(1500);
  ok(await pg.evaluate(()=>window.__mic)===0,'Gesundes Mikrofon wird in Ruhe gelassen');
  await pg.evaluate(()=>{ window.__mic=0; mic.stream={getAudioTracks:()=>[{readyState:'live',muted:true}],getTracks:()=>[]}; speak('Wall'); setTimeout(()=>{mic.stream={getAudioTracks:()=>[{readyState:'live',muted:false}],getTracks:()=>[]}},900) });
  await pg.waitForTimeout(2900);
  ok(await pg.evaluate(()=>window.__mic)===0,'Gibt iOS das Mikrofon selbst zurück, wird nicht neu geöffnet');

  console.log('== Serienlänge ==');
  const deck=async(cfg)=>pg.evaluate(c=>{ R={cfg:c,deckP:[],deckS:[],D:{kind:'pass'},stage:'pass'}; return makeDeck(c.tP).join(',') },cfg);
  const base={order:'series',amt:'time',count:20,minutes:10,tP:['wall','lane']};
  ok(await deck({...base,ser:0})==='wall,wall,wall,wall,wall,lane,lane,lane,lane,lane','Zeit, Auto: 5 nacheinander (wie bisher)');
  ok(await deck({...base,ser:3})==='wall,wall,wall,lane,lane,lane','Zeit, 3 nacheinander');
  ok((await deck({...base,ser:10})).split(',').length===20,'Zeit, 10 nacheinander je Ziel');
  ok(await deck({...base,amt:'count',ser:0})==='wall,wall,wall,wall,wall,wall,wall,wall,wall,wall,lane,lane,lane,lane,lane,lane,lane,lane,lane,lane','Anzahl, Auto: verteilt wie bisher (20/2)');
  ok(await deck({...base,amt:'count',ser:5})==='wall,wall,wall,wall,wall,lane,lane,lane,lane,lane','Anzahl, 5 nacheinander');
  ok((await deck({...base,order:'mix',ser:3})).split(',').length===10,'Gemischt ignoriert die Serienlänge');
  await pg.evaluate(()=>{ go('home');  });
  const hasUi=await pg.evaluate(()=>!!document.querySelector('#cSer')&&!!document.querySelector('#wSer'));
  ok(hasUi,'Einstellung „Serienlänge“ ist im Training vorhanden');
  await pg.evaluate(()=>{ const c=curCfg(); c.d='p53'; c.order='series'; c.amt='time'; renderHome() });
  await pg.waitForTimeout(300);
  ok(!(await pg.evaluate(()=>document.querySelector('#wSer').classList.contains('hidden'))),'Serienlänge sichtbar bei „Serie“');
  const chipsT=await pg.$$eval('#cSer .chip',e=>e.map(x=>x.textContent));
  ok(chipsT.join('|')==='Auto|3×|5×|7×|10×','Chips: '+chipsT.join(' '));
  await pg.evaluate(()=>{[...document.querySelectorAll('#cSer .chip')].find(x=>x.textContent==='7×').click()}); await pg.waitForTimeout(300);
  ok(await pg.evaluate(()=>curCfg().ser)===7,'7× gewählt und gespeichert');
  ok((await pg.textContent('#cfgSum')).includes('Serie ×7'),'Zusammenfassung nennt „Serie ×7“');
  await pg.evaluate(()=>{ const c=curCfg(); c.order='mix'; renderHome() }); await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>document.querySelector('#wSer').classList.contains('hidden')),'Bei „Gemischt“ ausgeblendet');

  ok(errs.length===0,'Keine Browser-Fehler'+(errs.length?': '+errs[0]:''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
