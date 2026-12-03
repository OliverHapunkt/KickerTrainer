/* Browsertest: Bilanz-Umbau – Mein Bereich / Spiele / Gegner / Rangliste, Elo-Verlauf je Spiel, Spieldauer. */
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
  await new Promise(r=>srv.listen(8142,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8142/',{waitUntil:'networkidle'}); await pg.waitForTimeout(500);
  // 5 Spiele an zwei Abenden: Tag A (3 Spiele: S S N), Tag B (2 Spiele: S N). Tore mit Zeiten (Abend A: 6-Minuten-Spiele).
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, day=864e5, now=Date.now();
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,user_id:opp,nickname:'Basti',kind:'account'});
    D.ratings.push({player_id:me,kind:'single',rating:1010,games:5,wins:3});
    const res=[[1,'A',0],[1,'A',1],[0,'A',2],[1,'B',0],[0,'B',1]]; let r=1000;
    res.forEach(([win,d,i],k)=>{
      const id='m'+k, t0=now-(d==='A'?5:2)*day+i*20*60e3, before=r; r+=win?12:-8;
      D.matches.push({id,host_id:me,mode:'single',detail:'full',goals_per_set:5,sets_to_win:1,state:'confirmed',rev:1,category:'ranked',
        started_at:new Date(t0).toISOString(),finished_at:new Date(t0+360e3).toISOString(),created_at:new Date(t0).toISOString()});
      D.match_players.push({match_id:id,player_id:me,team:1,is_host:true},{match_id:id,player_id:opp,team:2,is_host:false});
      D.match_sets.push({match_id:id,set_no:1,score1:win?5:3,score2:win?3:5,winner_team:win?1:2});
      for(let g=0;g<4;g++) D.goals.push({match_id:id,set_no:1,seq:g+1,team:g%2?2:1,scorer_id:g%2?opp:me,scorer_position:g%3?'off':'def',own_goal:false,t:new Date(t0+g*120e3).toISOString()});
      D.rating_history.push({player_id:me,kind:'single',match_id:id,at:new Date(t0+360e3).toISOString(),before,after:r});
    });
    __fake.persist();
  },[ME,OPP]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const body=()=>pg.textContent('#rankBody').then(t=>t.replace(/\s+/g,' '));
  await pg.evaluate(()=>go('rank')); await pg.waitForTimeout(900);

  await pg.screenshot({path:'/tmp/b_me.png',fullPage:true});
  console.log('== Mein Bereich ==');
  let b=await body();
  ok(/Mein Bereich.*Spiele.*Gegner.*Rangliste/.test(b),'Vier Unterreiter');
  ok(b.includes('3 – 2'),'Übersicht 3–2');
  ok(!b.includes('Remis'),'Kein Remis ohne Remis-Spiele');
  ok(/Spieldauer/.test(b)&&/Ø pro Spiel6:00 min/.test(b),'Spieldauer Ø 6:00 aus den Torzeiten');
  ok(/Sturm.*Abwehr/.test(b),'Sturm/Abwehr');
  ok(/Filter\s*Gesamte Zeit/.test(b)&&!(await pg.$('#bzCat')),'Filter eingeklappt mit Zusammenfassung');
  ok(await pg.$eval('#bzTabs .chip',x=>x.scrollWidth<=x.clientWidth+1),'„Mein Bereich“ nicht abgeschnitten');
  ok(/Spielverhalten/.test(b)&&/Knappe Spiele60 % \(3\/5\)/.test(b),'Knappe Spiele 60 % (3/5)');
  ok(/Du triffst zuerst60 % \(3\/5\)/.test(b),'Zuerst getroffen: 3 von 5');
  ok(!/Lieblingsgegner/.test(b),'Kein Lieblingsgegner bei nur einem Gegner');

  console.log('== Elo-Verlauf ==');
  await pg.click('#bzElo'); await pg.waitForTimeout(400);
  b=await body();
  await pg.screenshot({path:'/tmp/b_elo.png',fullPage:true});
  ok(b.includes('Elo-Verlauf Einzel')&&b.includes('5 Spiele'),'Verlauf Einzel, 5 Spiele');
  ok(await pg.$('.bzbig polyline')!==null,'Kurve gezeichnet');
  ok((await pg.$$('.bzbig .sep')).length===1,'Eine Trennlinie zwischen den zwei Spieltagen');
  ok((await pg.$$('#rankBody [data-mid]')).length===5,'Fünf Spiele in der Liste');
  await pg.click('#rankBody [data-mid] >> nth=0'); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Spiel öffnet das Detail');
  await pg.click('#lobBack'); await pg.waitForTimeout(500);
  ok(await vis('rank')&&(await body()).includes('Elo-Verlauf'),'Zurück zum Verlauf');
  await pg.click('#bzBack'); await pg.waitForTimeout(300);

  console.log('== Spiele ==');
  await pg.click('#bzTabs .chip:has-text("Spiele")'); await pg.waitForTimeout(300);
  b=await body();
  ok((await pg.$$('#rankBody .card')).length>=2&&(await pg.$$('#rankBody [data-mid]')).length===5,'Fünf Spiele in zwei Tageskarten');
  await pg.screenshot({path:'/tmp/b_games.png',fullPage:true});
  ok(b.includes('gegen Basti'),'Gegner genannt');
  ok(b.includes('3 Spiele')&&b.includes('2 Spiele'),'Tageszusammenfassung');
  await pg.click('#rankBody [data-mid] >> nth=1'); await pg.waitForTimeout(800);
  ok(await vis('lobby'),'Spiel öffnet das Detail');
  await pg.click('#lobBack'); await pg.waitForTimeout(500);
  ok(await vis('rank')&&(await body()).includes('gegen Basti'),'Zurück in die Spieleliste');

  console.log('== Gegner / Rangliste ==');
  await pg.click('#bzTabs .chip:has-text("Gegner")'); await pg.waitForTimeout(300);
  ok((await pg.$$('#rankBody [data-opp]')).length===1,'Ein Gegner');
  await pg.click('#bzTabs .chip:has-text("Rangliste")'); await pg.waitForTimeout(600);
  ok((await body()).includes('Deine Teilnahme'),'Rangliste');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
