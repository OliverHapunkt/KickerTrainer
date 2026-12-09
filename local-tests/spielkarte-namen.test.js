/* Browsertest: Spielkarte mit Namen statt „Team 1/2“ und Positionstausch im Doppel.
   (Kopf unten bewusst verkürzt)
   Ursprüngliche Beschreibung:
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
  await new Promise(r=>srv.listen(8147,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8147/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, t0=Date.now()-3600e3, id='m-dbl', C='33333333-0000-4000-8000-000000000003', Dn='44444444-0000-4000-8000-000000000004';
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,user_id:opp,nickname:'Basti',kind:'account'},
      {id:C,user_id:null,nickname:'Cara',kind:'guest'},{id:Dn,user_id:null,nickname:'Dino',kind:'guest'});
    D.matches.push({id,host_id:opp,mode:'double',detail:'full',goals_per_set:5,sets_to_win:1,state:'finished',rev:1,
      finished_at:new Date(t0+600e3).toISOString(),started_at:new Date(t0).toISOString(),category:'ranked',created_at:new Date(t0).toISOString()});
    D.match_players.push({match_id:id,player_id:opp,team:1,position:'off',is_host:true},{match_id:id,player_id:C,team:1,position:'def',is_host:false},
      {match_id:id,player_id:me,team:2,position:'off',is_host:false},{match_id:id,player_id:Dn,team:2,position:'def',is_host:false});
    D.match_sets.push({match_id:id,set_no:1,score1:2,score2:3,winner_team:2});
    // Team 2: Ich (Sturm), Ich (Sturm), dann Dino (Sturm) → Tausch; Team 1 unverändert
    const g=[[2,me,'off'],[1,opp,'off'],[2,me,'off'],[1,C,'def'],[2,Dn,'off']];
    g.forEach(([tm,sc,ps],i)=>D.goals.push({match_id:id,set_no:1,seq:i+1,team:tm,scorer_id:sc,scorer_position:ps,own_goal:false,t:new Date(t0+i*60e3).toISOString()}));
    __fake.persist();
  },[ME,OPP]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  await pg.evaluate(()=>pOpenMatch('m-dbl')); await pg.waitForTimeout(900);
  const t=await pg.textContent('#lobBody');
  ok(/Basti & Cara/.test(t)&&/Ich & Dino/.test(t),'Teams mit Namen statt „Team 1/2“');
  ok(/Basti & Cara(\s*Gast)?\s*(offen|bestätigt)/.test(t)&&/Ich & Dino(\s*Gast)?\s*(offen|bestätigt)/.test(t),'Stand-Zeilen mit Namen')
  ok((await pg.$$('#lobBody .tlteam')).length===2,'Namen oben und unten an der Zeitleiste');
  ok((await pg.$$('#lobBody .tline .swp')).length===1,'Genau ein Tausch-Zeichen auf der Zeitleiste');
  ok((await pg.$$('#lobBody .swrow')).length===1&&/Positionstausch · Dino vorne, Ich hinten/.test(t),'Tauschzeile mit Namen im Torverlauf');
  await pg.screenshot({path:'/tmp/karte.png',fullPage:true});
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
