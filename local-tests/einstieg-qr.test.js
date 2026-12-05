/* Browsertest: Neuer Spieler scannt den Tisch-QR mit der Kamera (v3.53).
   Erwartet: kein Installations-Hinweis, keine Einführung, Konto direkt auf der Spiel-Seite, danach automatisch in der Tisch-Lobby. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}
});
const HOST='22222222-0000-4000-8000-000000000002', NEW='33333333-0000-4000-8000-000000000003';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8159,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  let signup=null;
  await pg.route('**/functions/v1/code-login', async r=>{ const b=JSON.parse(r.request().postData()||'{}');
    if(b.action==='signup'){ signup=b; return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({code:'ABCDEFGHJKLM',session:{access_token:'fake|'+NEW+'|',refresh_token:'r'}})}) }
    if(b.action==='login') return r.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'bad_login'})});
    return r.fulfill({status:400,body:'{}'}) });
  // Vorbereitung: Tisch mit Hausregeln anlegen (ohne Anmeldung im Browser des Neuen)
  await pg.goto('http://127.0.0.1:8159/info.html'); 
  await pg.evaluate(([h,n])=>{const D=__fake.DB;
    D.players.push({id:h,user_id:h,nickname:'Stammgast',kind:'account'},{id:n,user_id:n,nickname:'Neuling',kind:'account'});
    D.kicker_tables=[{id:'t1',name:'Keller',code:'KELL2345',group_id:null,model:null,created_by:h,locked:false,
      house:{mode:'double',detail:'simple',gps:7,stw:2,cat:'casual',rules:{win_by:1,scope:'all',cap:null,draw_at:null}}}];
    __fake.persist(); localStorage.setItem('__fakeuid',''); localStorage.setItem('__newstart','1');},[HOST,NEW]);
  // Scan mit der Kamera: Browser, nicht angemeldet, nichts gesehen
  await pg.goto('http://127.0.0.1:8159/?t=kell2345',{waitUntil:'networkidle'}); await pg.waitForTimeout(1500);
  ok(!(await pg.$('.dlg')),'Kein Installations-Hinweis und keine Einführung nach dem Scan');
  const body=await pg.textContent('#playBody');
  ok(/Mitspielen/.test(body) && /Fast geschafft/.test(body),'Spiel-Seite: „Mitspielen“ mit Hinweis zum Scan');
  ok(await pg.isVisible('#pAcNew') && await pg.isVisible('#pAcHave'),'Knöpfe „Ich bin neu“ und „Ich habe schon ein Konto“');
  // Ich habe schon ein Konto: zuerst der Hinweis auf die App
  await pg.click('#pAcHave'); await pg.waitForTimeout(400);
  if(await pg.$('.dlg .legal, .dlg input[type=checkbox]')){ const cb=await pg.$$('.dlg input[type=checkbox]'); for(const c of cb) await c.check(); await pg.click('.dlg .dbtns .primary'); await pg.waitForTimeout(400) }
  const hv=await pg.textContent('.dlg');
  ok(/schon auf dem Handy/.test(hv) && /Code scannen/.test(hv) && await pg.isVisible('#pAcN'),'„Schon ein Konto“: erst Hinweis auf die App, dann Nickname + Code');
  await pg.click('.dlg .dbtns button:has-text("Abbrechen")'); await pg.waitForTimeout(300);
  // Ich bin neu
  await pg.click('#pAcNew'); await pg.waitForTimeout(400);
  if(await pg.$('.dlg input[type=checkbox]') && !(await pg.$('.dlg .dinput'))){ const cb=await pg.$$('.dlg input[type=checkbox]'); for(const c of cb) await c.check(); await pg.click('.dlg .dbtns .primary'); await pg.waitForTimeout(400) }
  ok(/Wie sollen dich die anderen sehen/.test(await pg.textContent('.dlg')),'„Ich bin neu“: Frage nach dem Nickname');
  await pg.fill('.dlg .dinput','Neuling'); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(600);
  ok(signup && signup.nick==='Neuling','Konto wird angelegt');
  const cd=await pg.textContent('.dlg');
  ok(/Jetzt einen Screenshot machen/.test(cd) && /ABC-DEF/.test(cd),'Code-Fenster mit deutlicher Screenshot-Aufforderung');
  ok(await pg.isDisabled('.dlg .dbtns button'),'Weiter erst nach dem Häkchen');
  await pg.check('.dlg .codeok'); await pg.click('.dlg .dbtns button'); await pg.waitForTimeout(2500);
  const lob=await pg.evaluate(()=>__fake.DB.lobbies.find(l=>l.table_id==='t1'&&l.state==='open'));
  ok(lob && lob.host_id==='33333333-0000-4000-8000-000000000003','Danach automatisch in der Tisch-Lobby, als Host');
  const m=lob && await pg.evaluate(id=>__fake.DB.matches.find(x=>x.lobby_id===id),lob.id);
  ok(m && m.mode==='double' && m.goals_per_set===7 && m.sets_to_win===2,'Lobby startet mit den Hausregeln (Doppel bis 7, 2 Sätze)');
  const lt=await pg.evaluate(()=>document.body.innerText);
  ok(/scannen einfach den QR-Code am Tisch „Keller“/.test(lt),'Lobby erklärt: die anderen scannen den Tisch-QR');
  ok(!/Tisch Tisch/.test(lt),'Kein „Tisch Tisch“');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
