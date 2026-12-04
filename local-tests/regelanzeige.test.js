/* Browsertest: Regelanzeige im Spielkopf – „bis 5“ + „+2 · max 8“ im Entscheidungssatz, Hinweis „Verlängerung“ ab 5:4. */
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
  await new Promise(r=>srv.listen(8150,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8150/',{waitUntil:'networkidle'}); await pg.waitForTimeout(500);
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, id='m-rl';
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,owner_id:me,nickname:'Gast',kind:'guest'});
    D.matches.push({id,host_id:me,mode:'single',detail:'full',goals_per_set:5,sets_to_win:2,state:'running',rev:1,category:'casual',
      started_at:new Date().toISOString(),created_at:new Date().toISOString(),win_by:2,win_by_scope:'decider',goal_cap:8});
    D.match_players.push({match_id:id,player_id:me,team:1,is_host:true},{match_id:id,player_id:opp,team:2,is_host:false});
    D.match_sets.push({match_id:id,set_no:1,score1:0,score2:0,winner_team:null});
    __fake.persist();
  },[ME,OPP]);
  await pg.evaluate(()=>pOpen('m-rl')); await pg.waitForTimeout(900);
  const head=()=>pg.textContent('#mHead');
  const tap=async t=>{await pg.click('#mArea .ptile[data-team="'+t+'"]'); await pg.waitForTimeout(250)};
  let h=await head();
  ok(/bis 5/.test(h)&&!/\+2/.test(h),'Satz 1: nur „bis 5“ (+2 gilt erst im Entscheid): '+h.replace(/\s+/g,' '));
  for(let i=0;i<5;i++) await tap(1);           // Satz 1 an mich
  for(let i=0;i<5;i++) await tap(2);           // Satz 2 an Gast → Entscheid
  h=await head();
  ok(/\+2 · max 8/.test(h),'Entscheidungssatz: „+2 · max 8“ am Regel-Knopf: '+h.replace(/\s+/g,' '));
  ok(!/Verlängerung/.test(h),'Noch keine Verlängerung');
  for(let i=0;i<4;i++){ await tap(1); await tap(2) }  // 4:4
  await tap(1);                                      // 5:4
  h=await head();
  ok(/Verlängerung/.test(h)&&/bei 8 Schluss/.test(h),'Bei 5:4 Hinweis Verlängerung: '+h.replace(/\s+/g,' '));
  await pg.screenshot({path:'/tmp/regel.png'});
  ok(await pg.evaluate(()=>document.documentElement.scrollWidth<=375),'Kein waagerechtes Scrollen');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
