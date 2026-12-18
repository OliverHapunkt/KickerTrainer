/* Browsertest v3.84: Doppel mit Gästen, jeder zählt selbst: Der bestimmte Spieler zählt auch die Gäste der Gegenseite mit. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const H='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8203,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  const asUser=async(uid)=>{
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8203/',{waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  };
  await asUser(B);
  await pg.evaluate(([h,b])=>{
    const D=__fake.DB, id='m-gg', now=new Date().toISOString();
    D.players.push({id:h,user_id:h,nickname:'Olli',kind:'account'},{id:b,user_id:b,nickname:'Basti',kind:'account'},
      {id:'g1',nickname:'Gast Eins',kind:'guest',owner_id:h},{id:'g2',nickname:'Gast Zwei',kind:'guest',owner_id:h});
    D.matches.push({id,host_id:h,mode:'double',detail:'full',goals_per_set:9,sets_to_win:1,state:'running',rev:1,started_at:now,category:'casual',created_at:now,count_all:false});
    D.match_players.push({match_id:id,player_id:h,team:1,position:'def',is_host:true,device:'own'},{match_id:id,player_id:b,team:1,position:'off',is_host:false,device:'own'},
      {match_id:id,player_id:'g1',team:2,position:'off',is_host:false,device:null},{match_id:id,player_id:'g2',team:2,position:'def',is_host:false,device:null});
    D.match_sets.push({match_id:id,set_no:1,score1:0,score2:0,winner_team:null});
    __fake.persist();
  },[H,B]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(1200);
  await pg.evaluate(()=>pMineOpen('m-gg')); await pg.waitForTimeout(1200);
  const btns=await pg.$$eval('#miBtns .migstb',b=>b.map(x=>x.textContent+'|'+(x.dataset.team||'')));
  ok(btns.length===2&&btns.every(t=>/\|2$/.test(t)),'Basti (Sturm) sieht beide Gäste der Gegenseite: '+btns.join(', '));
  await pg.click('#miBtns .migstb[data-sc="g1"]'); await pg.waitForTimeout(900);
  const g=await pg.evaluate(()=>__fake.DB.goals.filter(x=>x.match_id==='m-gg').map(x=>x.team+':'+x.scorer_id));
  ok(g.length===1&&g[0]==='2:g1','Tor für das Gäste-Team, Schütze Gast Eins: '+g.join(','));
  await asUser(H);
  await pg.evaluate(()=>{ const D=__fake.DB.match_players.find(x=>x.match_id==='m-gg'&&x.player_id==='11111111-0000-4000-8000-000000000001'); D.device='own'; __fake.persist() });
  ok(errs.length===0,'Keine JS-Fehler '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
