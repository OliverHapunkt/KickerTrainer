/* Browsertest: Betrieb – Eintrag unter Mehr nur für Admin, Zahlen werden angezeigt. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
async function run(br,admin){
  const ctx=await br.newContext({viewport:{width:390,height:844}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(([u,a])=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u); if(a) localStorage.setItem('__fakeadmin','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, [ME,admin]);
  await pg.goto('http://127.0.0.1:8153/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(()=>{__fake.DB.players.push({id:'11111111-0000-4000-8000-000000000001',user_id:'11111111-0000-4000-8000-000000000001',nickname:'Ich',kind:'account'})});
  await pg.evaluate(()=>go('settings')); await pg.waitForTimeout(1200);
  return {pg,errs};
}
(async()=>{
  await new Promise(r=>srv.listen(8153,'127.0.0.1',r));
  const br=await chromium.launch();
  // normales Konto
  let {pg,errs}=await run(br,false);
  ok(!(await pg.isVisible('#smBetrieb')),'Normales Konto: kein Eintrag „Betrieb“');
  ok(!(await pg.isVisible('#betrieb')),'Normales Konto: Seite nicht sichtbar');
  ok(errs.length===0,'Keine Fehler (normal): '+errs.join(' | ')); await pg.context().close();
  // Admin
  ({pg,errs}=await run(br,true));
  ok(await pg.isVisible('#smBetrieb'),'Admin: Eintrag „Betrieb“ sichtbar');
  await pg.click('#smBetrieb'); await pg.waitForTimeout(1200);
  const t=(await pg.textContent('#betrieb')).replace(/\s+/g,' ');
  ok(await pg.isVisible('#betrieb'),'Admin: Seite offen');
  ok(/Konten gesamt13/.test(t)&&/neu in 7 Tagen4/.test(t),'Registrierungen: '+t.slice(0,120));
  ok(/Cara/.test(t)&&/Paul/.test(t)&&/2 Sp\. · 0 Tr\./.test(t),'Zuletzt neu mit Zählern');
  ok(/gespielt gesamt31/.test(t)&&/Ø Spielzeit9,5 min/.test(t),'Spiele und Spielzeit');
  ok(/abgebrochen6 \(16 %\)/.test(t),'Abbruchquote 6 von 37');
  ok(/mind\. 1 Spiel8 von 13 \(62 %\)/.test(t),'Bindung');
  ok((await pg.$$('.bbbars i')).length===90,'Drei Verläufe mit je 30 Tagen');
  await pg.screenshot({path:'/tmp/betrieb.png',fullPage:false});
  await pg.click('#setBack'); await pg.waitForTimeout(300);
  ok(!(await pg.isVisible('#betrieb')),'Zurück zum Menü blendet Seite aus');
  ok(errs.length===0,'Keine Fehler (Admin): '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
