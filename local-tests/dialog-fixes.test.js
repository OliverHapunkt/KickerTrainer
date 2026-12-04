/* Tisch (v3.25): ohne Netz mehrere Spiele anlegen, zählen, später hochladen.
   Dazu der behobene Fehler: Tipps anderer Spiele gehen beim Öffnen nicht mehr verloren.
   „Kein Netz“ = navigator.onLine false UND der Ersatz-Client antwortet mit „Failed to fetch“. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8145,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{
    // Netzzustand übersteht einen Neustart der Seite (wie bei einem echten Funkloch)
    window.__noNet = sessionStorage.getItem('__noNet') === '1';
    if(window.__noNet) setTimeout(()=>{ if(window.__fake) __fake.offline = true }, 0);
    Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get(){return !window.__noNet}});
    try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token',
        JSON.stringify({user:{id:'11111111-0000-4000-8000-000000000001',email:'test@example.org'}}));
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.goto('http://127.0.0.1:8145/',{waitUntil:'networkidle'}); await pg.waitForTimeout(900);
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const txt=sel=>pg.textContent(sel);
  const score=async()=>(await txt('#mScore')).replace(/\s/g,'');
  const toasts=()=>pg.$$eval('.toast',t=>t.map(x=>x.textContent).join(' | '));
  const net=async on=>{ await pg.evaluate(o=>{ window.__noNet=!o; __fake.offline=!o; sessionStorage.setItem('__noNet', o?'0':'1');
    if(o) window.dispatchEvent(new Event('online')) }, on) };
  const tap=async i=>{ await pg.click('#mArea .ptile >> nth='+i); await pg.waitForTimeout(150) };
  const DB=f=>pg.evaluate(f);

  const pickT=async(key)=>{ await pg.click('.dlg [data-t="'+key+'"]'); await pg.waitForTimeout(350) };
  const DBm=()=>pg.evaluate(()=>window.__fake.DB.matches.map(m=>({tbl:m.tbl||null,n:m.tbl_name||null})));

  console.log('== Erklärung im Regel-Dialog ==');
  await pg.click('#pNick'); await pg.waitForTimeout(200);
  await pg.fill('.dlg .dinput','Olli'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(400);
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.click('#pcInvite button:has-text("Per Code einladen")'); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  await pg.click('#lobSet'); await pg.waitForTimeout(300); await pg.click('.dlg [data-s="rules"]'); await pg.waitForTimeout(400);
  const title=await pg.textContent('.dlg .dtitle');
  await pg.click('.dlg [data-tip-k="rlLead"]'); await pg.waitForTimeout(300);
  ok(await pg.$$eval('.overlay.dlg',d=>d.length)===1&&(await pg.textContent('.dlg .dtitle'))===title,'Regel-Dialog bleibt offen');
  ok(!!(await pg.$('.dlg .tipinline')),'Erklärung klappt im Dialog auf');
  await pg.click('.dlg [data-tip-k="rlLead"]'); await pg.waitForTimeout(200);
  ok(!(await pg.$('.dlg .tipinline')),'Zweiter Tipp klappt wieder zu');
  await pg.click('.dlg .dbtns button:last-child'); await pg.waitForTimeout(300);

  console.log('== Ergebnis verschwindet, wenn das Spiel gelöscht wird ==');
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(300);
  await pg.click('#pcInvite button:has-text("Nur Gäste")'); await pg.waitForTimeout(200);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(200);
  await (await pg.$$('#pLineup .slot'))[1].click(); await pg.waitForTimeout(250);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(250);
  await pg.fill('.dlg .dinput','Jan'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(350);
  await pg.click('#pStart'); await pg.waitForTimeout(700);
  await tap(0); await tap(0); await tap(0); await pg.waitForTimeout(900);
  ok(await vis('msummary'),'Ergebnis offen');
  await pg.evaluate(()=>pEndAfter(P.id,'done','delete')); await pg.waitForTimeout(500);
  ok(!(await vis('msummary'))&&await vis('play'),'Nach Löschen: Ergebnis zu, zurück auf Spielen');

  ok(errs.length===0,'Keine Browser-Fehler'+(errs.length?': '+errs[0]:''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
