/* Browsertest: Spieldetail (nur lesen) und Bestätigungs-Banner.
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
  await new Promise(r=>srv.listen(8141,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8141/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  // Spiel: OPP ist Host, ich Team 2; 5:3; Torverlauf mit Zeiten; nicht bestätigt
  if(process.env.X2) await pg.evaluate(()=>{ window.__x2=1 });
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, t0=Date.now()-3600e3, id='m-detail';
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,user_id:opp,nickname:'Basti',kind:'account'});
    D.matches.push({id,host_id:opp,mode:'single',detail:'full',goals_per_set:5,sets_to_win:1,state:'finished',rev:1,
      finished_at:new Date(t0+600e3).toISOString(),started_at:new Date(t0).toISOString(),category:'ranked',created_at:new Date(t0).toISOString()});
    D.match_players.push({match_id:id,player_id:opp,team:1,position:null,is_host:true},{match_id:id,player_id:me,team:2,position:null,is_host:false});
    D.match_sets.push({match_id:id,set_no:1,score1:3,score2:5,winner_team:2});
    const seq=[2,2,1,2,1,2,1,2];
    seq.forEach((tm,i)=>D.goals.push({match_id:id,set_no:1,seq:i+1,team:tm,scorer_id:tm===1?opp:me,scorer_position:i===3?'def':'off',own_goal:false,t:new Date(t0+i*60e3).toISOString()}));
    if(window.__x2){ D.match_sets.push({match_id:id,set_no:2,score1:5,score2:1,winner_team:1}); [1,1,1,2,1,1].forEach((tm,i)=>D.goals.push({match_id:id,set_no:2,seq:i+1,team:tm,scorer_id:tm===1?opp:me,scorer_position:'off',own_goal:false,t:new Date(t0+700e3+i*45e3).toISOString()})) }
    __fake.persist();
  },[ME,OPP]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);

  // Banner: sichtbar auf dem Start-Reiter
  ok(await vis('todoBar'),'Banner sichtbar');
  ok(/1 Spiel wartet auf deine Bestätigung/.test(await pg.textContent('#todoBar')),'Banner nennt die Zahl');
  await pg.evaluate(()=>go('settings')); await pg.waitForTimeout(300);
  ok(await vis('todoBar'),'Banner auch in anderen Reitern');

  // Antippen → Detail mit Bestätigungskarte
  await pg.click('#todoBar'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Banner öffnet das Spiel');
  ok(!(await vis('todoBar')),'Im Spiel selbst kein Banner');
  let t=await pg.textContent('#lobBody');
  await pg.screenshot({path:'/tmp/detail.png',fullPage:true});
  ok(/Ergebnis/.test(t)&&/Torverlauf/.test(t)&&/Eckdaten/.test(t),'Ergebnis, Torverlauf, Eckdaten da');
  ok(/Dauer/.test(t)&&/7:00 min/.test(t),'Dauer aus den Torzeiten (7:00)');
  ok(/Abwehr/.test(t),'Position im Torverlauf');
  ok((await pg.$$('#lobBody .tline .ball')).length===8,'Spielkarte: acht Bälle auf der Zeitleiste');
  ok((await pg.$$('#lobBody .tline .ball.t1')).length===3,'Davon drei oben (Team 1)');
  ok(!!(await pg.$('#lobBody .tline .domln'))&&(await pg.$$('#lobBody .tlset')).length>=1,'Dominanzlinie und Satz-Block da');
  ok(await pg.$eval('#lobBody details.tlgoals',e=>!e.open),'Einzelne Tore standardmäßig zugeklappt');
  ok(await pg.$('#lobOk')!==null,'Bestätigen-Knopf da');
  ok(await pg.$('#lobClose')===null&&await pg.$('#lobGone')===null&&await pg.$('#lobNext')===null,'Keine Lobby-Knöpfe');
  await pg.click('#lobOk'); await pg.waitForSelector('.dlg .dbtns [data-i="0"]'); await pg.click('.dlg .dbtns [data-i="1"], .dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(100);
  // Dialog: ok ist je nach Reihenfolge i=0 oder 1 – beide Varianten probieren
  await pg.waitForTimeout(800);
  const conf=await pg.evaluate(()=>__fake.DB.match_confirmations.length);
  if(!conf){ const b=await pg.$$('.dlg .dbtns button'); if(b.length){ await b[b.length-1].click(); await pg.waitForTimeout(900) } }
  ok(await pg.evaluate(()=>__fake.DB.match_confirmations.length)>=1,'Bestätigung gespeichert');
  await pg.click('#lobBack'); await pg.waitForTimeout(800);
  ok(await vis('play')||await vis('settings'),'Zurück verlässt das Spiel');
  await pg.evaluate(()=>{TODO.at=0;todoBarUpdate(true)}); await pg.waitForTimeout(800);
  ok(!(await vis('todoBar')),'Nach Bestätigung kein Banner mehr');

  // Letzte Spiele → Detail, nicht Lobby
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(1200);
  const row=await pg.$('#pRecent [data-mid]');
  ok(!!row,'Spiel in „Letzte Spiele“');
  await row.click(); await pg.waitForTimeout(900);
  t=await pg.textContent('#lobBody');
  ok(/Torverlauf/.test(t)&&!/Lobby schließen/.test(t),'Detail ohne „Lobby schließen“');
  await pg.click('#lobBack'); await pg.waitForTimeout(600);
  ok(await vis('play'),'Zurück zu Spielen');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
