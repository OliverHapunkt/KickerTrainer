/* Browsertest: Spielerprofil – Einstieg aus der Aufstellung, Inhalt, „nicht freigegeben“, Schalter in Mehr.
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
  await new Promise(r=>srv.listen(8149,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8149/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([me,opp])=>{
    const D=__fake.DB, t0=Date.now()-3600e3, id='m-prof';
    D.players.push({id:me,user_id:me,nickname:'Ich',kind:'account'},{id:opp,user_id:opp,nickname:'Basti',kind:'account'});
    D.matches.push({id,host_id:opp,mode:'single',detail:'full',goals_per_set:5,sets_to_win:1,state:'confirmed',rev:1,category:'ranked',
      finished_at:new Date(t0+600e3).toISOString(),started_at:new Date(t0).toISOString(),created_at:new Date(t0).toISOString()});
    D.match_players.push({match_id:id,player_id:opp,team:1,position:null,is_host:true},{match_id:id,player_id:me,team:2,position:null,is_host:false});
    D.match_sets.push({match_id:id,set_no:1,score1:5,score2:3,winner_team:1});
    D.match_confirmations.push({match_id:id,player_id:me,rev:1,decision:'ok'});
    [1,1,1,2,1,2,1,2].forEach((tm,i)=>D.goals.push({match_id:id,set_no:1,seq:i+1,team:tm,scorer_id:tm===1?opp:me,scorer_position:tm===1?(i<3?'off':'def'):'off',own_goal:false,t:new Date(t0+i*60e3).toISOString()}));
    __fake.recompute();
  },[ME,OPP]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1200);
  const dlgText=()=>pg.evaluate(()=>{const d=document.querySelector('.dlg');return d?d.textContent:''});
  await pg.evaluate(()=>pOpenMatch('m-prof')); await pg.waitForTimeout(900);
  ok((await pg.$$('#lobBody .plink')).length===2,'Beide Spieler in der Aufstellung antippbar');
  await pg.evaluate(()=>[...document.querySelectorAll('#lobBody .plink')].find(x=>x.textContent.includes('Basti')).click()); await pg.waitForTimeout(700);
  let t=await dlgText();
  ok(/Basti/.test(t)&&/Elo Einzel/.test(t)&&/vorläufig/.test(t),'Profil: Name, Elo, vorläufig bei wenigen Spielen: '+t.replace(/\s+/g,' ').slice(0,120));
  ok(/Aus dem Sturm/.test(t)&&/Aus der Abwehr/.test(t),'Profil: Torverteilung Sturm/Abwehr');
  ok(!/Eigentor/.test(t)&&!/@/.test(t),'Keine E-Mail, keine Eigentore ohne Eigentor');
  await pg.screenshot({path:'/tmp/profil.png'});
  await pg.evaluate(()=>document.querySelector('.dlg [data-i]:last-child').click()); await pg.waitForTimeout(300);
  ok(!(await pg.$('.dlg')),'Schließen');

  // eigenes Profil: ohne „Du gegen“-Knopf
  await pg.evaluate(()=>[...document.querySelectorAll('#lobBody .plink')].find(x=>x.textContent.includes('Ich')).click()); await pg.waitForTimeout(700);
  t=await dlgText(); ok(/Ich/.test(t)&&/du/.test(t),'Eigenes Profil zeigt „du“');
  await pg.evaluate(()=>document.querySelector('.dlg [data-i]:last-child').click()); await pg.waitForTimeout(300);

  // Basti verbirgt sein Profil
  await pg.evaluate(([o])=>{__fake.DB.players.find(x=>x.id===o).profile_vis='private';__fake.persist()},[OPP]);
  await pg.evaluate(()=>[...document.querySelectorAll('#lobBody .plink')].find(x=>x.textContent.includes('Basti')).click()); await pg.waitForTimeout(500);
  ok(!(await pg.$('.dlg')),'Verborgen: kein Profilfenster');
  ok(await pg.evaluate(()=>/Basti hat das Profil nicht freigegeben/.test(document.body.textContent)),'Verborgen: verständliche Meldung');

  // Schalter in Mehr › Spieler-Profil
  await pg.evaluate(()=>{pClose&&pClose();go('settings')}); await pg.waitForTimeout(400);
  await pg.click('[data-go="profil"]'); await pg.waitForTimeout(500);
  ok(/Mitspieler & Gruppen/.test((await pg.textContent('#prof')).replace(/&amp;/g,'&')),'Standard: Mitspieler & Gruppen');
  await pg.click('#profVis'); await pg.waitForTimeout(500);
  ok(await pg.evaluate(([m])=>__fake.DB.players.find(x=>x.id===m).profile_vis,[ME])==='private','Schalter speichert „private“');
  ok(/nur du/.test(await pg.textContent('#prof')),'Anzeige: nur du');
  await pg.click('#profVis'); await pg.waitForTimeout(500);
  ok(await pg.evaluate(([m])=>__fake.DB.players.find(x=>x.id===m).profile_vis,[ME])==='mates','Wieder freigeben');

  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
