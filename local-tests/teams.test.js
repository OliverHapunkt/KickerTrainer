/* Browsertest: Teams – Unterreiter Gruppen › Teams, Stufe, Name ab 6 Spielen, Name in Spielkarte, Lobby und Rangliste. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001', OPP='22222222-0000-4000-8000-000000000002', C='33333333-0000-4000-8000-000000000003', D='44444444-0000-4000-8000-000000000004';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8151,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8151/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([me,b,c,d])=>{
    const D=__fake.DB, N={[me]:'Ich',[b]:'Basti',[c]:'Cara',[d]:'Dani'};
    [me,b,c,d].forEach(u=>D.players.push({id:u,user_id:u,nickname:N[u],kind:'account',ranking_opt_in:true}));
    for(let i=0;i<12;i++){ const id='t'+i, t0=Date.now()-(20-i)*864e5;
      D.matches.push({id,host_id:me,mode:'double',detail:'simple',goals_per_set:5,sets_to_win:1,state:'confirmed',rev:1,category:'ranked',
        finished_at:new Date(t0+6e5).toISOString(),started_at:new Date(t0).toISOString(),created_at:new Date(t0).toISOString()});
      D.match_players.push({match_id:id,player_id:me,team:1,position:'off',is_host:true},{match_id:id,player_id:b,team:1,position:'def',is_host:false},
        {match_id:id,player_id:c,team:2,position:'off',is_host:false},{match_id:id,player_id:d,team:2,position:'def',is_host:false});
      const w=i%4===3?2:1; D.match_sets.push({match_id:id,set_no:1,score1:w===1?5:3,score2:w===2?5:3,winner_team:w});
      [b,c,d].forEach(p=>D.match_confirmations.push({match_id:id,player_id:p,rev:1,decision:'ok'})); }
    // Ich + Cara: nur 2 gemeinsame Spiele
    for(let i=0;i<2;i++){ const id='u'+i, t0=Date.now()-(30-i)*864e5;
      D.matches.push({id,host_id:me,mode:'double',detail:'simple',goals_per_set:5,sets_to_win:1,state:'confirmed',rev:1,category:'casual',
        finished_at:new Date(t0+6e5).toISOString(),started_at:new Date(t0).toISOString(),created_at:new Date(t0).toISOString()});
      D.match_players.push({match_id:id,player_id:me,team:1,is_host:true},{match_id:id,player_id:c,team:1,is_host:false},
        {match_id:id,player_id:b,team:2,is_host:false},{match_id:id,player_id:d,team:2,is_host:false});
      D.match_sets.push({match_id:id,set_no:1,score1:5,score2:1,winner_team:1}); }
    __fake.recompute();
  },[ME,OPP,C,D]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1200);
  const body=sel=>pg.textContent(sel);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(600);
  ok(await pg.$('#grSub .chip'),'Unterreiter Gruppen/Teams da');
  await pg.click('#grSub .chip:has-text("Teams")'); await pg.waitForTimeout(900);
  let t=await body('#groupsBody');
  ok(/Du & Basti/.test(t)&&/12 Spiele/.test(t),'Team mit Basti, 12 Spiele: '+t.replace(/\s+/g,' ').slice(0,160));
  ok(/Du & Cara/.test(t)&&/2 Spiele/.test(t),'Team mit Cara, 2 Spiele');
  ok(!/Dani/.test(t),'Gegner Dani ist kein Team von mir');
  ok((await pg.$$('.tmbadge')).length===1&&(await pg.textContent('.tmbadge'))==='Team','Stufe „Team“ nur bei Basti (ab 6)');
  ok(/Noch 13 bis „Eingespielt“/.test(t)&&/Noch 4 bis „Team“/.test(t),'Fortschritt bis zur nächsten Stufe');
  ok((await pg.$$('[data-tm]')).length===1,'Name vergeben nur ab 6 Spielen');
  await pg.click('[data-tm]'); await pg.waitForTimeout(300);
  await pg.fill('.dlg .dinput','Kurbelkönige'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  t=await body('#groupsBody');
  ok(/Kurbelkönige/.test(t)&&/mit Basti/.test(t)&&/Name von dir/.test(t),'Name gespeichert und angezeigt');
  await pg.screenshot({path:'/tmp/teams.png'});
  // Spielkarte
  await pg.evaluate(()=>pOpenMatch('t11')); await pg.waitForTimeout(900);
  ok(/Kurbelkönige/.test(await body('#lobBody')),'Spielkarte/Aufstellung zeigt den Teamnamen');
  await pg.evaluate(()=>{ try{pClose()}catch(e){} });
  // Rangliste Paarungen
  await pg.evaluate(()=>go('rank')); await pg.waitForTimeout(900);
  await pg.click('#bzTabs .chip:has-text("Rangliste")'); await pg.waitForTimeout(900);
  await pg.click('#rankBody .chip:has-text("Paarungen")'); await pg.waitForTimeout(900);
  t=await body('#rankBody');
  ok(/Kurbelkönige/.test(t)&&/Ich & Basti|Basti & Ich/.test(t),'Rangliste Paarungen: Teamname + Spieler');
  // Basti ändert den Namen
  await pg.evaluate(async([b])=>{ __fake.setUid(b); const sb=await sbInit(); await sb.rpc('set_team_name',{p_partner:'11111111-0000-4000-8000-000000000001',p_name:'Die Zwei'}); __fake.setUid('11111111-0000-4000-8000-000000000001') },[OPP]);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(300); await pg.click('#grSub .chip:has-text("Teams")'); await pg.waitForTimeout(900);
  t=await body('#groupsBody');
  ok(/Die Zwei/.test(t)&&/Name von Basti/.test(t),'Partner ändert, ich sehe es');
  await pg.click('#grSub .chip:has-text("Gruppen")'); await pg.waitForTimeout(500);
  ok(/Gruppe anlegen/.test(await body('#groupsBody')),'Zurück zu Gruppen');
  ok(await pg.evaluate(()=>document.documentElement.scrollWidth<=375),'Kein waagerechtes Scrollen');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
