/* Browsertest: Hilfe-Seite (v3.58) – Themen, Drill-down, Suche, Bilder, interne Verweise. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=require('path').resolve(__dirname,'..');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp'};
const srv=http.createServer((rq,rs)=>{let p=decodeURIComponent(rq.url.split('?')[0]);if(p==='/')p='/index.html';
 try{const b=fs.readFileSync(path.join(ROOT,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{await new Promise(r=>srv.listen(8188,'127.0.0.1',r));const br=await chromium.launch();
 const errs=[], bad=[];
 const ctx=await br.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
 const pg=await ctx.newPage(); pg.on('pageerror',e=>errs.push(e.message)); pg.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 const U='http://127.0.0.1:8188/hilfe.html';
 await pg.goto(U,{waitUntil:'networkidle'}); await pg.waitForTimeout(300);
 ok(await pg.$$eval('.tile',e=>e.length)===7,'Start: 7 Themen-Kacheln');
 await pg.screenshot({path:'/tmp/h1_start.png'});
 await pg.click('.tile:has-text("Tische")'); await pg.waitForTimeout(400);
 ok(/Tische & QR-Code/.test(await pg.textContent('.crumb')) && (await pg.$$eval('.row',e=>e.length))===11,'Thema Tische: 11 Einträge');
 await pg.screenshot({path:'/tmp/h2_thema.png'});
 await pg.click('.row:has-text("Zusammenführen")'); await pg.waitForTimeout(500);
 ok(/Doppelt angelegt/.test(await pg.textContent('h2')) && await pg.isVisible('.shots img'),'Detail mit Bild');
 await pg.screenshot({path:'/tmp/h3_detail.png'});
 await pg.evaluate(()=>window.scrollTo(0,99999)); await pg.waitForTimeout(200); await pg.screenshot({path:'/tmp/h3b_detail.png'});
 await pg.click('.pager .nx'); await pg.waitForTimeout(300);
 ok(/Ort und Seriennummer/.test(await pg.textContent('h2')),'Weiter › nächstes Thema');
 await pg.goBack(); await pg.waitForTimeout(300); ok(/Doppelt angelegt/.test(await pg.textContent('h2')),'Zurück im Browser');
 await pg.click('.shots [data-z]'); await pg.waitForTimeout(200); ok(await pg.isVisible('.zoom'),'Bild antippen vergrößert'); await pg.click('.zoom'); 
 // Suche
 await pg.goto(U,{waitUntil:'networkidle'}); await pg.click('#q'); await pg.keyboard.type('kalib',{delay:40}); await pg.waitForTimeout(300);
 ok((await pg.$$eval('.row',e=>e.length))>=1 && /Schusserkennung/.test(await pg.textContent('.list')),'Suche „kalib“ findet Schusserkennung');
 ok(await pg.evaluate(()=>document.activeElement.id==='q') && (await pg.inputValue('#q'))==='kalib','Fokus bleibt beim Tippen');
 await pg.screenshot({path:'/tmp/h4_suche.png'});
 await pg.fill('#q','xyzqq'); await pg.dispatchEvent('#q','input'); await pg.waitForTimeout(200); ok(/Nichts gefunden/.test(await pg.textContent('main')),'Leere Suche');
 // alle Einträge durchgehen: Bilder laden
 const all=await pg.evaluate(()=>T.flatMap(t=>t.items.map(i=>'#t='+t.id+'&i='+i.id)));
 for(const h of all){ await pg.goto(U+h,{waitUntil:'networkidle'}); }
 ok(bad.length===0,'Alle Bilder/Links laden: '+bad.join(' '));
 // interne Links
 const links=await pg.evaluate(()=>{const out=[];T.forEach(t=>t.items.forEach(i=>{(i.b.match(/href="#t=[^"]+"/g)||[]).forEach(m=>out.push(m.slice(6,-1)))}));return out});
 const okL=await pg.evaluate(ls=>ls.every(l=>{const p=new URLSearchParams(l.slice(1));const t=T.find(x=>x.id===p.get('t'));return t&&(!p.get('i')||t.items.some(i=>i.id===p.get('i')))}),links);
 ok(okL,'Alle '+links.length+' internen Verweise zeigen auf echte Einträge');
 const d=await br.newPage({viewport:{width:1280,height:860}}); await d.goto(U+'#t=tische&i=tischbuch',{waitUntil:'networkidle'}); await d.waitForTimeout(300); await d.screenshot({path:'/tmp/h5_desktop.png'});
 await d.goto(U,{waitUntil:'networkidle'}); await d.screenshot({path:'/tmp/h6_desktop_start.png'});
 ok(errs.length===0,'Keine JS-Fehler '+errs.join('|'));
 await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN');})();
