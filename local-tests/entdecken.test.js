/* Browsertest: Entdecken (v3.65) – Tab-Name, Ansichten, Meine Tische, öffentliche Tischsuche, „In der Nähe“, Orte der Gruppe. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});
const ME='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002', G='99990000-0000-4000-8000-000000000001';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};
(async()=>{
  await new Promise(r=>srv.listen(8164,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:390,height:844},geolocation:{latitude:48.41,longitude:9.98},permissions:['geolocation']});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  await pg.addInitScript(u=>{try{
    localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
    localStorage.setItem('__fakeuid', u); localStorage.setItem('__newstart','1');
    localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
  }catch(e){}}, ME);
  await pg.goto('http://127.0.0.1:8164/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  await pg.evaluate(([a,b,g])=>{const D=__fake.DB;
    D.players.push({id:a,user_id:a,nickname:'Oli',kind:'account'},{id:b,user_id:b,nickname:'Basti',kind:'account'});
    D.groups.push({id:g,name:'Büro',invite_code:'ABCD2345'}); D.group_members.push({group_id:g,player_id:a,role:'owner'});
    D.kicker_tables=[
      {id:'t1',name:'Keller',code:'TQ000001',group_id:g,model:'leonhart',created_by:a,locked:false,place:{name:'Büro Ulm',city:'Ulm',lat:48.40,lon:9.99},listed:true},
      {id:'t2',name:'Kantine',code:'TQ000002',group_id:g,model:'bonzini',created_by:a,locked:false,place:{name:'Büro Ulm',city:'Ulm',lat:48.40,lon:9.99},listed:true},
      {id:'t3',name:'Daheim',code:'TQ000003',model:'leonhart',created_by:a,locked:false},
      {id:'t4',name:'Kneipe Tisch 1',code:'TQ000004',model:'leonhart',created_by:b,locked:false,place:{name:'Kneipe Rössle',city:'Berlin',lat:52.52,lon:13.40},listed:true}]; __fake.persist()},[ME,B,G]);
  await pg.reload({waitUntil:'networkidle'}); await pg.waitForTimeout(800);
  await pg.evaluate(()=>go('groups')); await pg.waitForTimeout(700);
  ok((await pg.textContent('#tabbar')).includes('Entdecken')&&!(await pg.textContent('#tabbar')).includes('Gruppen'),'Tab heißt „Entdecken“');
  ok(/Entdecken/.test(await pg.textContent('#groups .ptitle')),'Seitentitel „Entdecken“');
  await pg.click('#grSub .chip:has-text("Tische")'); await pg.waitForTimeout(700);
  let t=await pg.textContent('#txRes');
  ok(/Meine Tische/.test(t)&&/Keller/.test(t)&&/Kantine/.test(t)&&/Daheim/.test(t)&&!/Kneipe Tisch 1/.test(t),'Meine Tische: eigene und Gruppentische, nicht der fremde');
  ok(/Tische, die ihr Verwalter auffindbar gemacht hat/.test(await pg.textContent('#groupsBody')),'Hinweis zur Auffindbarkeit');
  // Suche
  await pg.fill('#txQ','rö'); await pg.waitForTimeout(700);
  t=await pg.textContent('#txRes');
  ok(/Gefunden/.test(t)&&/Kneipe Tisch 1/.test(t)&&/Kneipe Rössle, Berlin/.test(t),'Suche „rö“: fremder Tisch mit Ort ist auffindbar');
  ok(!/Daheim/.test(t),'Tisch ohne Ort bleibt unauffindbar');
  await pg.fill('#txQ','zzzz'); await pg.waitForTimeout(700);
  ok(/Kein Tisch gefunden/.test(await pg.textContent('#txRes')),'Keine Treffer: Hinweis');
  await pg.fill('#txQ','k'); await pg.waitForTimeout(700);
  ok(/Meine Tische/.test(await pg.textContent('#txRes')),'Unter 2 Zeichen: wieder „Meine Tische“');
  // Fremder Tisch antippen: öffentliche Karte ohne Code
  await pg.fill('#txQ','kneipe'); await pg.waitForTimeout(700);
  await pg.click('#txRes [data-txp="t4"]'); await pg.waitForTimeout(300);
  const dsh=await pg.textContent('.dsheet');
  ok(/Kneipe Rössle, Berlin/.test(dsh)&&/Tischstatistik/.test(dsh)&&/Hier spielen/.test(dsh)&&!/TQ000004/.test(dsh),'Fremder Tisch: Karte mit Ort, „Hier spielen“, ohne Code');
  ok(await pg.isVisible('.dsheet a[href*="openstreetmap"]'),'… mit Kartenlink');
  await pg.click('.dbtns [data-i="1"]'); await pg.waitForTimeout(200);
  // eigener Tisch aus der Suche → Tischseite
  await pg.fill('#txQ','keller'); await pg.waitForTimeout(700);
  await pg.click('#txRes [data-txp="t1"]'); await pg.waitForTimeout(700);
  ok(await pg.isVisible('.tsview'),'Eigener Tisch aus der Suche öffnet die Tischseite');
  await pg.click('.tsview [data-ts="back"]'); await pg.waitForTimeout(300);
  // In der Nähe (Ulm): Büro zuerst, mit Entfernung
  await pg.fill('#txQ',''); await pg.waitForTimeout(500);
  await pg.click('#txNear'); await pg.waitForTimeout(900);
  t=(await pg.textContent('#txRes')).replace(/\s+/g,' ');
  ok(/In der Nähe/.test(t)&&t.indexOf('Keller')<t.indexOf('Kneipe Tisch 1')&&/1,3 km/.test(t),'In der Nähe: Ulm zuerst, Entfernung 1,3 km: '+t.slice(0,90));
  ok(await pg.evaluate(()=>__fake.search.p_lat>48&&__fake.search.p_lon>9),'Suche bekommt den Standort');
  await pg.click('#txNear'); await pg.waitForTimeout(700);
  ok(/Meine Tische/.test(await pg.textContent('#txRes')),'Nähe aus: zurück zu „Meine Tische“');
  // Standort verweigert
  await pg.evaluate(()=>{navigator.geolocation.getCurrentPosition=(o,n)=>n({code:1})});
  await pg.click('#txNear'); await pg.waitForTimeout(400);
  ok((await pg.$$eval('.toast',a=>a.map(x=>x.textContent).join('|'))).includes('nicht erlaubt'),'Verweigerter Standort: Hinweis');
  // Gruppe: Orte abgeleitet
  await pg.click('#grSub .chip:has-text("Gruppen")'); await pg.waitForTimeout(500);
  await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  t=(await pg.textContent('#groupsBody')).replace(/\s+/g,' ');
  ok(/Orte.*Büro Ulm, Ulm.*2 Tische/.test(t),'Gruppenseite: Ort aus den Tischen abgeleitet (2 Tische am selben Ort)');
  ok(/Orte/.test(t)&&t.indexOf('Orte')<t.indexOf('Rangliste'),'Orte stehen vor der Rangliste');
  ok(errs.length===0,'Keine Fehler: '+errs.join(' | '));
  await br.close(); srv.close(); console.log(fails?fails+' FEHLER':'ALLE BESTANDEN'); process.exit(fails?1:0);
})();
