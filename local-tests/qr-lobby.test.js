/* Browsertest: QR-Code für die Lobby (v3.45).
   - Host: kleines QR-Symbol in der Code-Karte, antippen → großer QR-Code mit Link ?join=CODE
   - Mitspieler: „Code scannen“ im Beitritts-Dialog; Kamera wird durch einen Canvas-Stream mit dem QR-Code ersetzt
   - Link ?join=CODE (System-Kamera): App wechselt in „Spielen“ und tritt bei, Adresse wird aufgeräumt */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const H='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002', C='33333333-0000-4000-8000-000000000003';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8153,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  const asUser=async(uid,url)=>{
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto(url||'http://127.0.0.1:8153/',{waitUntil:'networkidle'}); await pg.waitForTimeout(900);
    await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
  };
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  // Spieler anlegen
  await asUser(H);
  await pg.evaluate(([h,b,c])=>{const D=__fake.DB;
    D.players.push({id:h,user_id:h,nickname:'Olli',kind:'account'},{id:b,user_id:b,nickname:'Basti',kind:'account'},{id:c,user_id:c,nickname:'Cara',kind:'account'});
    __fake.persist()},[H,B,C]);
  await asUser(H);
  await pg.click('#pcInvite button:has-text("Per Code einladen")').catch(()=>{}); await pg.waitForTimeout(200);
  await pg.click('#pLobby'); await pg.waitForTimeout(900);
  ok(await vis('lobby'),'Host: Lobby offen');
  const code=(await pg.textContent('#lobBody .code')).trim();
  ok(await pg.$('#lobBody .codecard .qrbtn'),'Kleines QR-Symbol in der Code-Karte');
  const cardH=await pg.$eval('#lobBody .codecard',e=>e.getBoundingClientRect().height);
  ok(cardH<260,'Karte bleibt kompakt ('+Math.round(cardH)+' px)');
  await pg.screenshot({path:'/tmp/qr_card.png'});
  await pg.click('#lobBody .qrbtn'); await pg.waitForTimeout(700);
  ok(await pg.$('.dlg .qrbig svg'),'Antippen: großer QR-Code im Dialog');
  await pg.screenshot({path:'/tmp/qr_show.png'});
  // Inhalt des QR-Codes mit jsQR lesen
  const txt=await pg.evaluate(async()=>{ await qrLoad('js/vendor/jsqr.js','jsQR');
    const svg=document.querySelector('.dlg .qrbig svg').outerHTML, img=new Image();
    await new Promise(r=>{img.onload=r;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
    const c=document.createElement('canvas');c.width=c.height=400;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,400,400);x.drawImage(img,0,0,400,400);
    const r=jsQR(x.getImageData(0,0,400,400).data,400,400);return r&&r.data});
  ok(txt&&txt.endsWith('?join='+code),'QR enthält App-Link mit Code: '+txt);
  await pg.evaluate(()=>document.querySelector('.dlg .dbtns button').click()); await pg.waitForTimeout(300);

  // Basti scannt
  await asUser(B);
  await pg.evaluate(async(t)=>{ // Kamera ersetzen: Canvas mit QR-Code als Videostream
    await qrLoad('js/vendor/qrcode.js','qrcode'); const q=qrcode(0,'M');q.addData(t);q.make();
    const c=document.createElement('canvas');c.width=c.height=480;const x=c.getContext('2d');
    const img=new Image();await new Promise(r=>{img.onload=r;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.createSvgTag({cellSize:8,margin:4}))});
    setInterval(()=>{x.fillStyle='#777';x.fillRect(0,0,480,480);x.drawImage(img,90,90,300,300)},50);
    window.__camAsked=0;
    navigator.mediaDevices.getUserMedia=async()=>{window.__camAsked++;return c.captureStream(15)};
  },txt);
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(400);
  ok(await pg.$('.dlg .kpscan'),'Beitritts-Dialog hat „Code scannen“');
  await pg.click('.dlg .kpscan');
  const okSeen=await pg.waitForSelector('.qrscan.ok',{timeout:3000}).then(()=>true).catch(()=>false);
  ok(okSeen,'Treffer sichtbar: Rahmen leuchtet grün mit Haken');
  if(okSeen){ await pg.waitForTimeout(250); await pg.screenshot({path:'/tmp/qr_ok.png'}) }
  ok(okSeen&&/Erkannt/.test(await pg.textContent('.qrscan .qrtip').catch(()=>'')),'Text „Erkannt · Code“');
  await pg.waitForTimeout(2000);
  ok(await pg.evaluate(()=>window.__camAsked===1),'Kamera angefragt');
  ok(!(await pg.$('.qrscan')),'Scanner schließt nach dem Erkennen');
  ok(await vis('lobby')&&/Du bist dabei|Bank/.test(await pg.textContent('#lobBody')),'Basti per Scan in der Lobby');
  ok(await pg.evaluate(()=>{return !document.querySelector('.qrscan video')}),'Kein Video-Element mehr (Kamera aus)');

  // Scanner abbrechen geht
  await asUser(C);
  await pg.evaluate(()=>{ const c=document.createElement('canvas');c.width=c.height=100; navigator.mediaDevices.getUserMedia=async()=>c.captureStream(5) });
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(300); await pg.click('.dlg .kpscan'); await pg.waitForTimeout(600);
  ok(await pg.$('.qrscan video'),'Scanner offen');
  await pg.screenshot({path:'/tmp/qr_scan.png'});
  await pg.click('#qrCancel'); await pg.waitForTimeout(300);
  ok(!(await pg.$('.qrscan'))&&await pg.$('.dlg .kp'),'Abbrechen: zurück zum Ziffernblock');
  await pg.evaluate(()=>document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove()));
  // Kamera verweigert
  await pg.evaluate(()=>{ navigator.mediaDevices.getUserMedia=async()=>{const e=new Error('x');e.name='NotAllowedError';throw e} });
  await pg.click('#pJoinBtn'); await pg.waitForTimeout(300); await pg.click('.dlg .kpscan'); await pg.waitForTimeout(400);
  ok(/Kamera nicht erlaubt/.test(await pg.evaluate(()=>document.body.textContent)),'Kamera verweigert: Hinweis, Ziffernblock bleibt');
  await pg.evaluate(()=>document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove()));

  // Link ?join=CODE (System-Kamera) – Cara in Üben-Modus gestartet
  await pg.addInitScript(([u])=>{try{ localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'train'})) }catch(e){}},[C]);
  await pg.goto('http://127.0.0.1:8153/?join='+code,{waitUntil:'networkidle'}); await pg.waitForTimeout(1800);
  ok(await vis('lobby'),'Link ?join: direkt in der Lobby');
  ok(!/join=/.test(await pg.evaluate(()=>location.href)),'Adresse aufgeräumt');
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(900);
  ok(await pg.evaluate(()=>!sessionStorage.getItem('kt_join')),'Kein zweiter Beitritt nach Neuladen');

  // ---------- Gruppe ----------
  await asUser(H);
  const gcode=await pg.evaluate(async()=>{const sb=await sbInit();const r=await sb.rpc('create_group',{p_name:'Stammtisch'});return r.data&&(r.data.invite_code||r.data.code)});
  const gid=await pg.evaluate(()=>__fake.DB.groups.slice(-1)[0].id);
  await pg.evaluate(id=>{go('groups');grOpen(id)},gid); await pg.waitForTimeout(900);
  ok(await pg.$('#groupsBody .grchead .qrbtn'),'Gruppe: QR-Symbol neben „Einladungscode“');
  await pg.click('#groupsBody .qrbtn'); await pg.waitForTimeout(700);
  const gtxt=await pg.evaluate(async()=>{ await qrLoad('js/vendor/jsqr.js','jsQR');
    const svg=document.querySelector('.dlg .qrbig svg').outerHTML, img=new Image();
    await new Promise(r=>{img.onload=r;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
    const c=document.createElement('canvas');c.width=c.height=400;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,400,400);x.drawImage(img,0,0,400,400);
    const r=jsQR(x.getImageData(0,0,400,400).data,400,400);return r&&r.data});
  ok(gtxt&&gtxt.endsWith('?group='+gcode),'Gruppen-QR enthält Link ?group=: '+gtxt);
  ok(/Gruppe/.test(await pg.textContent('.dlg .dtitle')),'Dialogtitel nennt die Gruppe');
  await pg.screenshot({path:'/tmp/qr_group.png'});
  await pg.evaluate(()=>document.querySelector('.dlg .dbtns button').click()); await pg.waitForTimeout(300);
  // Basti scannt die Gruppe
  await asUser(B);
  await pg.evaluate(async(t)=>{
    await qrLoad('js/vendor/qrcode.js','qrcode'); const q=qrcode(0,'M');q.addData(t);q.make();
    const c=document.createElement('canvas');c.width=c.height=480;const x=c.getContext('2d');
    const img=new Image();await new Promise(r=>{img.onload=r;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.createSvgTag({cellSize:8,margin:4}))});
    setInterval(()=>{x.fillStyle='#777';x.fillRect(0,0,480,480);x.drawImage(img,90,90,300,300)},50);
    navigator.mediaDevices.getUserMedia=async()=>c.captureStream(15);
  },gtxt);
  await pg.evaluate(()=>{GR.sub='groups';GR.open=null;GR.list=null;go('groups')}); await pg.waitForTimeout(800);
  await pg.click('#grJoin'); await pg.waitForTimeout(400);
  ok(await pg.$('.dlg .kpscan'),'Gruppen-Beitritt hat „Code scannen“');
  await pg.click('.dlg .kpscan'); await pg.waitForTimeout(2500);
  ok(/Dieser Gruppe beitreten/.test(await pg.evaluate(()=>{const d=document.querySelector('.dlg');return d?d.textContent:''})),'Nach Scan: Rückfrage wie beim Eintippen');
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  ok(await pg.evaluate(([b])=>__fake.DB.group_members.some(m=>m.player_id===b),[B]),'Basti ist in der Gruppe');
  // Lobby-Scanner lehnt Gruppen-Code ab
  ok(await pg.evaluate(t=>qrParse(t,'lobby')===null&&qrParse(t,'group')!==null,gtxt),'Lobby-Scanner ignoriert Gruppen-QR');
  // Link ?group= (System-Kamera)
  await asUser(C);
  await pg.goto('http://127.0.0.1:8153/?group='+gcode,{waitUntil:'networkidle'}); await pg.waitForTimeout(1800);
  ok(/Dieser Gruppe beitreten/.test(await pg.evaluate(()=>{const d=document.querySelector('.dlg');return d?d.textContent:''})),'Link ?group: Beitritts-Rückfrage erscheint');
  ok(!/group=/.test(await pg.evaluate(()=>location.href)),'Adresse aufgeräumt');

  ok(await pg.evaluate(()=>qrParse('123456')==='123456'&&qrParse('https://x/?join=654321')==='654321'&&qrParse('1234567')===null&&qrParse('hallo')===null),'qrParse');
  ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLES GRÜN'); process.exit(fails?1:0);
})();
