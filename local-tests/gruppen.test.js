/* Browsertest: Gruppen (v3.28).
   Vier Konten nacheinander in derselben Umgebung (wie lobby-beitritt.test.js).
   Was ein anderes Handy gleichzeitig tut, wird im selben Tab als dessen Konto
   über den Ersatz-Client aufgerufen (asOther). */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), HERE=__dirname;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((rq,rs)=>{let p=rq.url.split('?')[0];if(p==='/')p='/index.html';
  const base=p==='/fake-supabase.js'?HERE:ROOT;
  try{const b=fs.readFileSync(path.join(base,p));rs.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});rs.end(b)}catch(e){rs.writeHead(404);rs.end()}});

const H='11111111-0000-4000-8000-000000000001', B='22222222-0000-4000-8000-000000000002',
      C='33333333-0000-4000-8000-000000000003', D='44444444-0000-4000-8000-000000000004';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)fails++};

(async()=>{
  await new Promise(r=>srv.listen(8134,'127.0.0.1',r));
  const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:375,height:667}});
  await ctx.addInitScript({path:HERE+'/fake-supabase.js'});
  await ctx.addInitScript(()=>{ window.__noNet=false;
    Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get(){return !window.__noNet}}) });
  const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror: '+e.message));
  pg.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
  let cur=null;
  const asUser=async(uid)=>{
    cur=uid;
    await pg.addInitScript(([u])=>{try{
      localStorage.setItem('sb-ihbyurdtfjwhpladpmwz-auth-token', JSON.stringify({user:{id:u}}));
      localStorage.setItem('__fakeuid', u);
      localStorage.setItem('kt2_settings', JSON.stringify({onb:true, pwa:true, mode:'play'}));
    }catch(e){}}, [uid]);
    await pg.goto('http://127.0.0.1:8134/',{waitUntil:'networkidle'});
    await pg.waitForTimeout(800);
    await pg.evaluate(()=>{document.querySelectorAll('.overlay.dlg').forEach(e=>e.remove())});
    await pg.waitForTimeout(400);
  };
  const vis=id=>pg.evaluate(i=>!document.querySelector('#'+i).classList.contains('hidden'),id);
  const txt=sel=>pg.textContent(sel);
  const toasts=()=>pg.$$eval('.toast',t=>t.map(x=>x.textContent).join(' | '));
  const setNick=async(name)=>{
    await pg.waitForSelector('#pNick',{timeout:8000});
    await pg.click('#pNick'); await pg.waitForTimeout(250);
    await pg.fill('.dlg .dinput',name); await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(500);
  };
  const dlgOk=async(v)=>{ if(v!==undefined){ await pg.fill('.dlg .dinput',v) } await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(700) };
  const toGroups=async()=>{ await pg.evaluate(()=>{GR.open=null;GR.list=null;GR.detail=null;go('groups')}); await pg.waitForTimeout(900) };
  const G=()=>pg.evaluate(()=>window.__fake.DB.groups.slice());

  // --- Hanna legt Gruppe an ---
  await asUser(H); await setNick('Hanna');
  await toGroups();
  ok(await vis('groups'),'Tab Gruppen offen');
  ok((await txt('#groupsBody')).includes('Gruppe anlegen'),'Leere Liste bietet Anlegen an');
  await pg.click('#grNew'); await pg.waitForTimeout(300);
  await dlgOk('Kickerfreunde');
  ok((await G()).length===1,'Gruppe angelegt');
  ok((await txt('#groupsBody')).includes('Kickerfreunde'),'Detail zeigt den Namen');
  const code=(await G())[0].invite_code;
  ok((await txt('#grCode')).replace(/\s/g,'')===code,'Code sichtbar (4+4)');
  ok((await txt('#groupsBody')).includes('Hanna'),'Hanna steht als Mitglied drin');
  ok((await txt('#groupsBody')).includes('Gründer'),'Rolle Gründer angezeigt');
  ok(await pg.$('#grLeave')===null,'Gründer sieht kein Verlassen');
  // Gruppen-Gast
  await pg.click('#grGuest'); await pg.waitForTimeout(300); await dlgOk('Gastmann');
  ok((await txt('#groupsBody')).includes('Gastmann'),'Gast der Gruppe erscheint');
  await pg.click('#grGuest'); await pg.waitForTimeout(300); await dlgOk('Ab');
  ok((await toasts()).includes('Mindestens 3'),'Zu kurzer Gastname abgelehnt');

  // --- Basti tritt bei ---
  await asUser(B); await setNick('Basti');
  await toGroups();
  await pg.click('#grJoin'); await pg.waitForTimeout(300);
  await dlgOk('xxxxxxxx');
  ok((await toasts()).includes('Keine Gruppe'),'Falscher Code: Hinweis');
  await pg.click('#grJoin'); await pg.waitForTimeout(300);
  await dlgOk(code.slice(0,4).toLowerCase()+' '+code.slice(4).toLowerCase());
  const dtxt=await pg.textContent('.dlg');
  ok(dtxt.includes('Kickerfreunde')&&dtxt.includes('Nickname')&&dtxt.includes('Wertung'),'Beitritts-Dialog nennt Gruppe und was sichtbar wird');
  ok(await pg.evaluate(()=>window.__fake.DB.group_members.length)===1,'Vor der Zustimmung noch kein Mitglied');
  await pg.click('.dlg .dbtns [data-i="0"]'); await pg.waitForTimeout(900);
  ok(await pg.evaluate(()=>window.__fake.DB.group_members.length)===2,'Nach Zustimmung Mitglied');
  const dt=await txt('#groupsBody');
  ok(dt.includes('Hanna')&&dt.includes('Basti')&&dt.includes('Gastmann'),'Detail: Mitglieder und Gast');
  ok(await pg.$('#grLeave')!==null,'Mitglied sieht Verlassen');
  ok(await pg.$('[data-gdel]')===null,'Mitglied sieht kein Gast-Löschen');
  // Beitritt wiederholen: sagt „schon drin“
  await pg.click('#grBack'); await pg.waitForTimeout(500);
  ok((await txt('#groupsBody')).includes('Kickerfreunde'),'Liste zeigt die Gruppe');
  await pg.click('#grJoin'); await pg.waitForTimeout(300); await dlgOk(code);
  ok((await toasts()).includes('schon in'),'Doppelter Beitritt: Hinweis');

  // --- Spielansicht: Gruppe wählen, Gast der Gruppe zur Auswahl ---
  await pg.evaluate(()=>go('play')); await pg.waitForTimeout(1200);
  ok(await pg.$('#pcGroup')!==null,'Spielansicht bietet Gruppen-Auswahl');
  await pg.click('#pcGroup .chip:nth-child(2)'); await pg.waitForTimeout(1000);
  ok(await pg.evaluate(()=>pGroupId())===(await G())[0].id,'Gruppe gewählt');
  ok(await pg.evaluate(()=>pAll().some(p=>p.nickname==='Gastmann')),'Gruppen-Gast steht zur Auswahl');
  await pg.evaluate(()=>{PL.lineup[0]=PL.me.id;PL.lineup[1]=pAll().find(p=>p.nickname==='Gastmann').id;
    const gs=[{id:'g3',nickname:'X3'},{id:'g4',nickname:'X4'}]; PL.guests=gs; PL.lineup[2]='g3'; PL.lineup[3]='g4';});
  const mid=await pg.evaluate(async()=>{ const {sb}=await pSb(); const me=PL.me.id;
    const r=await sb.rpc('create_match',{p_mode:'double',p_detail:'simple',p_goals_per_set:5,p_sets_to_win:1,p_group_id:pGroupId(),
      p_players:[0,1,2,3].map(i=>({player_id:PL.lineup[i],team:i<2?1:2,position:null})),p_category:'ranked',p_rules:null,p_id:null});
    return r.data&&r.data.id });
  ok(await pg.evaluate(i=>{const m=window.__fake.DB.matches.find(x=>x.id===i);return m&&m.group_id},mid)===(await G())[0].id,'Spiel trägt die Gruppe');

  // --- Basti verlässt die Gruppe ---
  await toGroups(); await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  await pg.click('#grLeave'); await pg.waitForTimeout(300); await dlgOk();
  ok(await pg.evaluate(()=>window.__fake.DB.group_members.length)===1,'Basti ist ausgetreten');
  ok((await txt('#groupsBody')).includes('Gruppe anlegen'),'Zurück in der leeren Liste');

  // --- Hanna: löschen erst ohne Gäste ---
  await asUser(H); await toGroups(); await pg.click('[data-gid]'); await pg.waitForTimeout(900);
  await pg.click('#grDel'); await pg.waitForTimeout(300); await dlgOk();
  ok((await G()).length===1,'Gruppe mit Gast bleibt bestehen');
  ok((await toasts()).includes('Gäste'),'Hinweis: noch Gäste');
  await pg.click('[data-gdel]'); await pg.waitForTimeout(300); await dlgOk();
  ok(!(await txt('#groupsBody')).includes('Gastmann'),'Gast gelöscht');
  await pg.click('#grDel'); await pg.waitForTimeout(300); await dlgOk();
  ok((await G()).length===0,'Gruppe gelöscht');
  ok((await txt('#groupsBody')).includes('Gruppe anlegen'),'Danach leere Liste');

  ok(errs.length===0,'Keine Konsolenfehler'+(errs.length?': '+errs.slice(0,3).join(' || '):''));
  await br.close(); srv.close();
  console.log(fails?('\n'+fails+' FEHLER'):'\nalle grün'); process.exit(fails?1:0);
})();
