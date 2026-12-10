/* Browsertest: Ansagen als Tonaufnahmen (v3.69) – Aufnahmen laden, laufen über Web Audio, keine Sprachausgabe bei der Zielansage. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.mp3':'audio/mpeg'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8191,'127.0.0.1',r));
  const br=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ try{ localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'train', voiceOut:true})) }catch(e){}
    window.__spoken=[]; if(window.speechSynthesis){ const o=speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak=u=>{window.__spoken.push(u.text)} } });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  await pg.goto('http://127.0.0.1:8191/',{waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>ensureAudio()); await pg.waitForTimeout(1500);
  const n=await pg.evaluate(()=>Object.keys(clipBuf).length);
  ok(n===8,'Alle 8 Aufnahmen geladen ('+n+')');
  const d=await pg.evaluate(()=>CLIPS.map(k=>clipBuf[k]&&clipBuf[k].duration));
  ok(d.every(x=>x>0.15&&x<1),'Längen plausibel: '+d.map(x=>x&&x.toFixed(2)).join(' '));
  const r=await pg.evaluate(()=>{ const t0=performance.now(); ignoreUntil=0; const res=sayClips(['matchball','3']); return {res, ms:ignoreUntil-t0} });
  ok(r.res===true,'sayClips spielt');
  ok(r.ms>800 && r.ms<1400,'Mikro nur so lange ausgeblendet wie die Aufnahme ('+Math.round(r.ms)+' ms)');
  ok(await pg.evaluate(()=>sayClips(['gibtsnicht']))===false,'Fehlende Aufnahme → false (Rückfall Sprachausgabe)');
  // Zielansage im Training: keine Sprachausgabe
  await pg.evaluate(()=>{ window.__spoken.length=0; S.voiceOut=true; R={active:true,cfg:{timing:'free',window:2},D:{kind:'shot'},target:4,stage:'shot',phase:'ready'};
    setPhase=()=>{}; later=()=>{}; pulse=()=>{}; window.__said=[]; const sc=sayClips; sayClips=k=>{window.__said.push(k.join('+')); return sc(k)}; try{ call() }catch(e){ window.__callErr=String(e.stack).split('\n').slice(0,3).join(' | ') } });
  await pg.waitForTimeout(300);
  ok((await pg.evaluate(()=>window.__said.join(',')))==='4','Zielansage „4“ als Aufnahme');
  ok((await pg.evaluate(()=>window.__spoken.length))===0,'Zielansage ohne Sprachausgabe'+(await pg.evaluate(()=>window.__callErr?(' – '+window.__callErr):'')));
  ok(errs.length===0,'Keine Fehler'+(errs.length?': '+errs.slice(0,3).join(' || '):''));
  await br.close(); srv.close(); console.log(fails?('\n'+fails+' FEHLER'):'\nALLE OK'); process.exit(fails?1:0);
})();
