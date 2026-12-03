/* Browsertest: Spielzeit mit Pause (v3.37).
   Host zählt: Uhr läuft ab Start, Antippen = Pause (orange, pulsiert), nochmal = weiter;
   Tor während der Pause lässt die Uhr weiterlaufen; nach dem Ende steht sie, Spieldetail zeigt „Spielzeit“. */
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
  await new Promise(r=>srv.listen(8143,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(([u])=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u);
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, [ME]);
  await pg.goto('http://127.0.0.1:8143/',{waitUntil:'networkidle'}); await pg.waitForTimeout(500);
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, id='m-clk';
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,owner_id:me,nickname:'Gast',kind:'guest'});
    D.matches.push({id,host_id:me,mode:'single',detail:'full',goals_per_set:2,sets_to_win:1,state:'running',rev:1,category:'casual',
      started_at:new Date(Date.now()-65e3).toISOString(),created_at:new Date().toISOString(),win_by:1});
    D.match_players.push({match_id:id,player_id:me,team:1,is_host:true},{match_id:id,player_id:opp,team:2,is_host:false});
    D.match_sets.push({match_id:id,set_no:1,score1:0,score2:0,winner_team:null});
    __fake.persist();
  },[ME,OPP]);
  await pg.evaluate(()=>pOpen('m-clk')); await pg.waitForTimeout(900);
  const clk=()=>pg.$eval('#mHead .mclock',x=>({t:x.querySelector('b').textContent,p:x.classList.contains('paused')}));
  let c=await clk();
  ok(/^1:0[5-9]$/.test(c.t)&&!c.p,'Uhr läuft ab Start (≈1:05): '+c.t);
  await pg.waitForTimeout(2100);
  const c2=await clk(); ok(c2.t!==c.t,'Uhr tickt: '+c2.t);
  await pg.click('#mHead .mclock'); await pg.waitForTimeout(500);
  c=await clk();
  await pg.screenshot({path:'/tmp/clk_pause.png'});
  ok(c.p,'Antippen: Pause (orange)');
  ok(await pg.evaluate(()=>__fake.DB.matches[0].run_since===null&&__fake.DB.matches[0].played_ms>60000),'Server: Uhr steht, Zeit festgeschrieben');
  ok(/Pause/.test(await pg.textContent('#mHead .mclock')),'Beschriftung „Pause“');
  await pg.waitForTimeout(1500);
  ok((await clk()).t===c.t,'In der Pause steht die Zeit');
  await pg.click('#mHead .mclock'); await pg.waitForTimeout(500);
  ok(!(await clk()).p&&await pg.evaluate(()=>!!__fake.DB.matches[0].run_since),'Nochmal antippen: läuft weiter');
  await pg.click('#mHead .mclock'); await pg.waitForTimeout(500);
  ok((await clk()).p,'Wieder Pause');
  // Tor während der Pause: Uhr läuft weiter
  await pg.click('#mArea .ptile[data-team="1"]'); await pg.waitForTimeout(150);
  ok(await pg.evaluate(()=>{const b=document.querySelectorAll('#mScore > b');return b[0].classList.contains('gpop')&&!b[1].classList.contains('gpop')}),'Tor-Effekt: Zahl der Torseite springt');
  ok(await pg.evaluate(()=>document.querySelector('#match').classList.contains('gfl0')&&document.querySelector('#match').classList.contains('gft1')),'Tor-Effekt: linke Seite leuchtet in Teamfarbe');
  await pg.waitForTimeout(1000);
  ok(await pg.evaluate(()=>!document.querySelector('#match').classList.contains('gfl0')),'Leuchten verschwindet wieder');
  ok(await pg.evaluate(()=>!!__fake.DB.matches[0].run_since),'Tor in der Pause: Uhr läuft weiter');
  await pg.click('#mArea .ptile[data-team="1"]'); await pg.waitForTimeout(1200);
  ok(await pg.evaluate(()=>['finished','confirmed'].includes(__fake.DB.matches[0].state)&&!__fake.DB.matches[0].run_since&&__fake.DB.matches[0].played_ms>60000),'Spielende: Uhr steht, Zeit gespeichert');
  ok(!(await pg.$('#mHead .mclock')),'Nach dem Ende keine Uhr im Kopf');
  // Spieldetail
  await pg.evaluate(()=>{ document.querySelectorAll('.overlay').forEach(e=>e.classList.add('hidden')); pClose && pClose() });
  await pg.evaluate(()=>pOpenMatch('m-clk')); await pg.waitForTimeout(900);
  const t=await pg.textContent('#lobBody');
  ok(/Spielzeit\s*1:\d\d min/.test(t)&&/ohne Pausen/.test(t),'Detail: Spielzeit ohne Pausen');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
