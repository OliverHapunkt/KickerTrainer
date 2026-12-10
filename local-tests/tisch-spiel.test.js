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
  await new Promise(r=>srv.listen(8137,'127.0.0.1',r));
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
  await pg.goto('http://127.0.0.1:8137/',{waitUntil:'networkidle'}); await pg.waitForTimeout(900);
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

  console.log('== Tisch im Spiel ==');
  await pg.click('#pNick'); await pg.waitForTimeout(200);
  await pg.fill('.dlg .dinput','Olli'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(400);
  await pg.click('#pcMode button:has-text("Einzel")'); await pg.waitForTimeout(150);
  await pg.fill('#pcGps input','3'); await pg.waitForTimeout(150);
  await pg.click('#pcStw button:has-text("Nur ein Satz")'); await pg.waitForTimeout(200);
  await (await pg.$$('#pLineup .slot'))[1].click(); await pg.waitForTimeout(250);
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(250);
  await pg.fill('.dlg .dinput','Jan'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(350);
  ok((await txt('#pTbl')).includes('Leonhart Tournament'),'Neues Spiel: Vorgabe Leonhart Tournament');
  await pg.click('#pTbl'); await pg.waitForTimeout(300);
  const d1=await txt('.dlg');
  ok(d1.includes('Offizielle ITSF-Tische')&&['Leonhart Tournament','Bonzini B90','Garlando','Roberto Sport','Tornado'].every(x=>d1.includes(x)),'Dialog: fünf offizielle Tische');
  ok(['Fireball','Warrior','Rosengart','Ullrich Sport','Anderer'].every(x=>d1.includes(x)),'Dialog: anerkannte und „Anderer“');
  ok(d1.includes('✓')&&d1.includes('Standard'),'Dialog markiert gewählt und Standard');
  await pickT('bonzini');
  ok((await txt('#pTbl')).includes('Bonzini B90'),'Auswahl Bonzini übernommen');
  await pg.click('#pStart'); await pg.waitForTimeout(700);
  ok((await DBm()).length===1&&(await DBm())[0].tbl==='bonzini','Online-Spiel trägt den Tisch (bonzini)');
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(300);

  console.log('== Anderer mit Name ==');
  await pg.evaluate(()=>{ P=null; go('play') }); await pg.waitForTimeout(500);
  await pg.click('#pTbl'); await pg.waitForTimeout(300); await pickT('other');
  ok((await txt('.dlg')).includes('Anderes Tischmodell'),'Namensdialog erscheint');
  await pg.fill('.dlg .dinput','Kneipe Rössle'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(400);
  ok((await txt('#pTbl')).includes('Kneipe Rössle'),'Name steht im Tisch-Knopf');
  await pg.click('#pTbl'); await pg.waitForTimeout(300); await pickT('other');
  ok((await txt('.dlg')).includes('zuletzt')||(await txt('.dlg')).includes('✓'),'Zuletzt benutzter Name wird vorgeschlagen');
  await pg.click('.dlg .dbtns [data-i="1"]'); await pg.waitForTimeout(300);
  await pg.click('#pTbl'); await pg.waitForTimeout(300); await pickT('other');
  await pg.fill('.dlg .dinput',''); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(400);
  ok((await txt('#pTbl')).includes('Anderer Tisch'),'Anderer ohne Name: „Anderer Tisch“');

  console.log('== Offline-Spiel nimmt den Tisch mit ==');
  await pg.click('#pTbl'); await pg.waitForTimeout(300); await pickT('tornado');
  await net(false);
  await pg.click('#pStart'); await pg.waitForTimeout(500);
  await tap(0); await tap(0); await tap(0); await pg.waitForTimeout(300);
  await (await pg.$('#msumDone') ? pg.click('#msumDone') : pg.click('#msumNext').then(()=>pg.waitForTimeout(1000)).then(async()=>{ { await pg.evaluate(()=>{ __fake.othersLeave(); if(typeof L!=='undefined'&&L&&typeof pLobbyLoad==='function') return pLobbyLoad(L.id).then(()=>renderLobby()).catch(()=>{}) }); await pg.waitForTimeout(400); if(await pg.$('#lobClose')) await pg.click('#lobClose') } })); await pg.waitForTimeout(250); if(await pg.$('.dlg .dtitle:has-text("Lobby schließen")')){ await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(300) } await pg.waitForTimeout(400);
  ok((await DBm()).length===1,'Offline: Server kennt das Spiel noch nicht');
  await net(true); await pg.waitForTimeout(1500);
  const ms=await DBm();
  ok(ms.length===2&&ms.some(m=>m.tbl==='tornado'),'Nach dem Hochladen: Tisch tornado am Spiel');

  console.log('== Historie zeigt den Tisch ==');
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(1200);
  ok((await txt('#pRecent')).includes('Tornado'),'Letzte Spiele nennen den Tisch');
  await pg.evaluate(()=>{ BZ.view=null; go('rank'); BZ.tab='opp'; renderBilanz() }); await pg.waitForTimeout(900);
  await pg.evaluate(async()=>{ const o=document.querySelector('[data-opp]'); if(o) o.click() }); await pg.waitForTimeout(700);
  ok((await txt('#rankBody')).includes('Tornado'),'Bilanz: Begegnungen mit Gegner nennen den Tisch');

  ok(errs.length===0,'Keine Browser-Fehler'+(errs.length?': '+errs.slice(0,2).join(' | '):''));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE OK'); process.exit(fails?1:0);
})();
