/* PSSP Digital Testing Site: shared unlock, session and helper code.
   Loaded by the home page and by every test page. No passwords or answers live in this file. */
(function(){
  'use strict';
  var ROOT = new URL('..', document.currentScript.src).href;      /* site root, e.g. https://bsushin0.github.io/pssp-dts/ */
  var KEY = 'pssp-dts';
  var TIMEOUT_MIN = 60;                                            /* the unlock ends after this many minutes with no activity */
  var LIVE_HOST = 'bsushin0.github.io';
  var isDev = location.hostname !== LIVE_HOST;                     /* any other address is a preview copy */
  /* All saves go to main. To let a future editor work on a separate branch: create a `dev` branch on GitHub
     and set DEV_BRANCH to true. Preview copies (any address other than the live site) then read and write `dev`
     while the live site keeps using main. A setup can also pin one branch with gh.branch in its settings. */
  var DEV_BRANCH = false;
  function branchFor(gh){ return (DEV_BRANCH&&isDev)?'dev':((gh&&gh.branch)||'main'); }
  var enc = new TextEncoder();

  function unb64(s){ var b=atob(s), u=new Uint8Array(b.length); for(var i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u; }
  async function kek(pw,salt,iter){
    var base=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:salt,iterations:iter},base,{name:'AES-GCM',length:256},false,['decrypt']);
  }
  /* Opens data/private.enc.json with the test passcode or the admin passcode (same check the map test does).
     adminOnly: accept the admin passcode only. Returns the decrypted settings. */
  async function openBoth(pw, adminOnly){
    if(!(window.crypto&&crypto.subtle)) throw new Error('Use Edge or Chrome over https.');
    var r=await fetch(ROOT+'data/private.enc.json',{cache:'no-store'}); if(!r.ok) throw new Error('data/private.enc.json was not found.');
    var j=await r.json(); if(j.v!==4) throw new Error('private.enc.json is from an older setup. Make a new one with vault-setup.html.');
    var dk=null, names=adminOnly?['a']:['t','a'];
    for(var n=0;n<names.length&&!dk;n++){
      var w=j.wk[names[n]]; if(!w) continue;
      try{ dk=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(w.iv)},await kek(names[n]==='a'?pw.trim():pw,unb64(w.salt),w.iter),unb64(w.c)); }catch(e){}
    }
    if(!dk) throw new Error(adminOnly?'Wrong admin passcode.':'Wrong passcode.');
    var pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(j.iv)},await crypto.subtle.importKey('raw',dk,'AES-GCM',false,['decrypt']),unb64(j.c));
    return {p:JSON.parse(new TextDecoder().decode(pt)),dk:dk};
  }
  async function openPrivate(pw, adminOnly){ return (await openBoth(pw,adminOnly)).p; }

  /* ----- encrypted data files (data/*.enc.json), locked with the settings key that sits inside private.enc.json ----- */
  function b64(u8){ var s='',i; for(i=0;i<u8.length;i++) s+=String.fromCharCode(u8[i]); return btoa(s); }
  async function readData(path, dk){
    var r=await fetch(ROOT+path,{cache:'no-store'}); if(r.status===404) return null; if(!r.ok) throw new Error(path+' could not be loaded ('+r.status+').');
    var j=await r.json(); if(j.v!==1) throw new Error(path+' is in an unknown format.');
    var key=await crypto.subtle.importKey('raw',dk,'AES-GCM',false,['decrypt']), pt;
    try{ pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(j.iv)},key,unb64(j.c)); }catch(e){ throw new Error(path+' could not be opened with this passcode.'); }
    return JSON.parse(new TextDecoder().decode(pt));
  }
  async function sealData(dk, obj){
    var key=await crypto.subtle.importKey('raw',dk,'AES-GCM',false,['encrypt']), iv=crypto.getRandomValues(new Uint8Array(12));
    var ct=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv},key,enc.encode(JSON.stringify(obj)));
    return JSON.stringify({v:1,iv:b64(iv),c:b64(new Uint8Array(ct))})+'\n';
  }

  /* ----- session: kept for this browser tab only ----- */
  /* The testing login lasts for the whole sitting: it survives moving between the Testing home and the four tests, and ends when the page is refreshed, the tab is closed, it times out, or the evaluator signs out. */
  var NKEY='pssp-dts-note';
  try{
    var nav=(performance.getEntriesByType&&performance.getEntriesByType('navigation')||[])[0];
    if(nav&&nav.type==='reload'){ sessionStorage.removeItem(KEY); sessionStorage.setItem(NKEY,'This page was refreshed, so testing was locked. Enter the passcode and the evaluator details again.'); }
    else{
      var r0=JSON.parse(sessionStorage.getItem(KEY)||'null');
      /* a test was started and never finished (the evaluator left it with Back or a typed address): lock, so it cannot be redone or edited */
      if(r0&&r0.inTest){ sessionStorage.removeItem(KEY); sessionStorage.setItem(NKEY,'A test was started and not finished, so testing was locked. Enter the passcode and the evaluator details again.'); }
    }
  }catch(e){}
  /* coming back to a test page from the browser's back/forward cache counts as leaving it */
  window.addEventListener('pageshow',function(e){ try{ if(e.persisted){ var r=JSON.parse(sessionStorage.getItem(KEY)||'null'); if(r&&r.inTest){ sessionStorage.removeItem(KEY); sessionStorage.setItem(NKEY,'A test was started and not finished, so testing was locked. Enter the passcode and the evaluator details again.'); location.replace(location.href); } } }catch(x){} });
  function takeNote(){ try{ var m=sessionStorage.getItem(NKEY); sessionStorage.removeItem(NKEY); return m||''; }catch(e){ return ''; } }
  function raw(){ try{ return JSON.parse(sessionStorage.getItem(KEY)||'null'); }catch(e){ return null; } }
  function save(s){ s.at=Date.now(); try{ sessionStorage.setItem(KEY,JSON.stringify(s)); }catch(e){} }
  function lock(){ try{ sessionStorage.removeItem(KEY); sessionStorage.removeItem('pssp-dts-admin'); }catch(e){} }
  function session(){
    var s=raw(); if(!s) return null;
    if(Date.now()-(s.at||0) > TIMEOUT_MIN*60000){ lock(); return null; }
    return s;
  }
  async function unlock(pw, evName, evSp){
    evName=String(evName||'').trim().replace(/\s+/g,' '); evSp=String(evSp||'').trim().replace(/^sp[\s#.\-]*/i,'');
    if(evName.split(' ').length<2) throw new Error('Enter the evaluator full name (first and last).');
    if(!/^[0-9]+$/.test(evSp)) throw new Error('Enter the evaluator SP number (digits only).');
    await openPrivate(pw,false);
    save({pw:pw, evName:evName, evSp:evSp, taker:null});
  }
  function setTaker(name, sp){
    var s=session(); if(!s) return false;
    name=String(name||'').trim().replace(/\s+/g,' '); sp=String(sp||'').trim().replace(/^sp[\s#.\-]*/i,'');
    s.taker=(name||sp)?{name:name,sp:sp}:null; save(s); return true;
  }
  /* Called the moment a test is started. The login and the SP's details stay, so the evaluator can go straight to the next test, but this test is marked as running: leaving it before it is finished locks testing, so it cannot be redone or edited. */
  function begin(name, sp){
    var s=session(); if(!s) return;
    if(name||sp){ name=String(name||'').trim().replace(/\s+/g,' '); sp=String(sp||'').trim().replace(/^sp[\s#.\-]*/i,''); s.taker={name:name,sp:sp}; }
    s.inTest=true; save(s);
  }
  /* Called when a test is finished and its result is saved: the evaluator may go back to the Testing home. */
  function finish(){ var s=session(); if(s&&s.inTest){ s.inTest=false; save(s); } }
  /* any click or key press on a page that loads this file counts as activity */
  var lastTouch=0;
  function touch(){ var now=Date.now(); if(now-lastTouch<30000) return; lastTouch=now; var s=session(); if(s) save(s); var a=araw(); if(a&&Date.now()-(a.at||0)<=TIMEOUT_MIN*60000) asave(a); }
  ['click','keydown'].forEach(function(ev){ document.addEventListener(ev,touch,true); });

  /* One signed commit through GitHub's GraphQL createCommitOnBranch (GitHub signs these, so they pass "require signed commits").
     changes: {additions:[{path,contents(base64)}], deletions:[{path}]}. Throws an Error with .stale=true if the branch moved. */
  async function ghGql(gh, br, msg, changes){
    var base='https://api.github.com/repos/'+gh.repo, H={Authorization:'Bearer '+gh.token,Accept:'application/vnd.github+json'}, repo=gh.repo;
    try{ var rr=await fetch(base,{headers:H,cache:'no-store'}); if(rr.ok){ var rj=await rr.json(); if(rj&&rj.full_name) repo=rj.full_name; } }catch(e){}
    var rf=await fetch(base+'/git/ref/heads/'+br+'?t='+Date.now(),{headers:H,cache:'no-store'});
    if(!rf.ok) throw new Error('Could not read branch '+br+' (GitHub answered '+rf.status+')');
    var oid=(await rf.json()).object.sha;
    var q={query:'mutation($i:CreateCommitOnBranchInput!){createCommitOnBranch(input:$i){commit{oid}}}',
      variables:{i:{branch:{repositoryNameWithOwner:repo,branchName:br},message:{headline:msg},expectedHeadOid:oid,fileChanges:changes}}};
    var r=await fetch('https://api.github.com/graphql',{method:'POST',headers:Object.assign({'Content-Type':'application/json'},H),body:JSON.stringify(q)});
    var j=null; try{ j=await r.json(); }catch(e){}
    if(r.ok&&j&&!j.errors&&j.data&&j.data.createCommitOnBranch) return true;
    var m=(j&&j.errors&&j.errors[0]&&j.errors[0].message)||(j&&j.message)||('GitHub answered '+r.status), e=new Error('GitHub refused the save: '+m);
    e.stale=/expected|head|stale|changed|conflict/i.test(m); throw e;
  }
  function b64(text){ return btoa(unescape(encodeURIComponent(text))); }

  /* Saves a file to the repository with the autosave token from the settings (admin pages only). */
  async function ghPut(gh, path, text, msg){
    var br=branchFor(gh), url='https://api.github.com/repos/'+gh.repo+'/contents/'+path;
    var H={Authorization:'Bearer '+gh.token,Accept:'application/vnd.github+json'}, gerr=null;
    /* first choice: a signed GraphQL commit (works when the repository requires signed commits) */
    for(var g=0;g<4;g++){
      try{ await ghGql(gh,br,msg,{additions:[{path:path,contents:b64(text)}]}); return; }
      catch(e){ gerr=e; if(!e.stale) break; await new Promise(function(res){ setTimeout(res,700*(g+1)); }); }
    }
    /* fallback: the plain file-save call */
    for(var k=0;k<3;k++){
      var sha, r0=await fetch(url+'?ref='+br+'&t='+Date.now(),{headers:H,cache:'no-store'});
      if(r0.ok) sha=(await r0.json()).sha; else if(r0.status!==404) throw new Error('GitHub answered '+r0.status);
      var body={message:msg,content:b64(text),branch:br}; if(sha) body.sha=sha;
      var r=await fetch(url,{method:'PUT',headers:Object.assign({'Content-Type':'application/json'},H),body:JSON.stringify(body)});
      if(r.ok) return;
      if(r.status!==409&&r.status!==422) throw new Error('GitHub answered '+r.status+(r.status===401||r.status===403?' (the saved token may have expired)':''));
    }
    throw new Error('Could not save'+(gerr?' ('+gerr.message+')':' after 3 tries')+'.');
  }

  /* Deletes a file from the repository with the autosave token. Returns false if the file was already gone.
     Uses GitHub's GraphQL createCommitOnBranch: unlike the REST file-delete call, its commits are signed by GitHub
     (Verified), so it works when the repository requires signed commits. */
  async function ghDelete(gh, path, msg){
    var br=branchFor(gh), base='https://api.github.com/repos/'+gh.repo;
    var H={Authorization:'Bearer '+gh.token,Accept:'application/vnd.github+json'};
    var last='', repo=gh.repo;
    /* a renamed repository still answers REST calls under its old name, but GraphQL does not: ask for the current name */
    try{ var rr=await fetch(base,{headers:H,cache:'no-store'}); if(rr.ok){ var rj=await rr.json(); if(rj&&rj.full_name) repo=rj.full_name; } }catch(e){}
    for(var k=0;k<4;k++){
      var r0=await fetch(base+'/contents/'+path+'?ref='+br+'&t='+Date.now(),{headers:H,cache:'no-store'});
      if(r0.status===404) return false; if(!r0.ok) throw new Error('GitHub answered '+r0.status);
      var rf=await fetch(base+'/git/ref/heads/'+br+'?t='+Date.now(),{headers:H,cache:'no-store'});
      if(!rf.ok) throw new Error('Could not read branch '+br+' (GitHub answered '+rf.status+')');
      var oid=(await rf.json()).object.sha;
      var q={query:'mutation($i:CreateCommitOnBranchInput!){createCommitOnBranch(input:$i){commit{oid}}}',
        variables:{i:{branch:{repositoryNameWithOwner:repo,branchName:br},message:{headline:msg},expectedHeadOid:oid,fileChanges:{deletions:[{path:path}]}}}};
      var r=await fetch('https://api.github.com/graphql',{method:'POST',headers:Object.assign({'Content-Type':'application/json'},H),body:JSON.stringify(q)});
      var j=null; try{ j=await r.json(); }catch(e){}
      if(r.ok&&j&&!j.errors&&j.data&&j.data.createCommitOnBranch) return true;
      last=(j&&j.errors&&j.errors[0]&&j.errors[0].message)||(j&&j.message)||('GitHub answered '+r.status);
      if(!/expected|head|stale|changed|conflict/i.test(last)) break;   /* only a moved branch is worth retrying */
      await new Promise(function(res){ setTimeout(res,700*(k+1)); });
    }
    throw new Error('GitHub refused the delete: '+last);
  }
  /* Adds one line to the end of a plain text file in the repository (creates it the first time). */
  async function ghAppend(gh, path, line, msg){
    var br=branchFor(gh), url='https://api.github.com/repos/'+gh.repo+'/contents/'+path;
    var H={Authorization:'Bearer '+gh.token,Accept:'application/vnd.github+json'}, last;
    for(var k=0;k<4;k++){
      var old='', r0=await fetch(url+'?ref='+br+'&t='+Date.now(),{headers:H,cache:'no-store'});
      if(r0.ok){ var j=await r0.json(); old=decodeURIComponent(escape(atob(String(j.content||'').replace(/\n/g,'')))); } else if(r0.status!==404) throw new Error('GitHub answered '+r0.status);
      var text=old+(old&&old.slice(-1)!=='\n'?'\n':'')+line+'\n';
      try{ await ghGql(gh,br,msg,{additions:[{path:path,contents:b64(text)}]}); return; }
      catch(e){ last=e; if(!e.stale) throw e; await new Promise(function(res){ setTimeout(res,700*(k+1)); }); }
    }
    throw last||new Error('Could not save after 4 tries.');
  }

  /* ----- admin session: one sign-in for every setup page, kept for this browser tab only ----- */
  var AKEY='pssp-dts-admin';
  function araw(){ try{ return JSON.parse(sessionStorage.getItem(AKEY)||'null'); }catch(e){ return null; } }
  function asave(s){ s.at=Date.now(); try{ sessionStorage.setItem(AKEY,JSON.stringify(s)); }catch(e){} }
  function adminLock(){ try{ sessionStorage.removeItem(AKEY); }catch(e){} }
  function adminSession(){ var s=araw(); if(!s) return null; if(Date.now()-(s.at||0)>TIMEOUT_MIN*60000){ adminLock(); return null; } return s; }
  function cleanName(n){ return String(n||'').trim().replace(/\s+/g,' '); }
  function cleanSp(n){ return String(n||'').trim().replace(/^sp[\s#.\-]*/i,''); }
  async function adminSignIn(pw,name,sp){
    name=cleanName(name); sp=cleanSp(sp);
    if(name.split(' ').length<2) throw new Error('Enter your full name (first and last).');
    if(!/^[0-9]+$/.test(sp)) throw new Error('Enter your SP number (digits only).');
    var o=await openBoth(pw,true);
    if(Array.isArray(o.p.admins)&&o.p.admins.indexOf(+sp)<0) throw new Error('SP '+sp+' is not on the admin list.');
    asave({pw:pw.trim(),name:name,sp:sp}); o.name=name; o.sp=sp; o.who=name+', SP '+sp; return o;
  }
  async function adminOpen(){
    var s=adminSession(); if(!s) return null;
    try{ var o=await openBoth(s.pw,true); o.name=s.name; o.sp=s.sp; o.who=s.name+', SP '+s.sp; asave(s); return o; }catch(e){ adminLock(); return null; }
  }
  /* Puts the admin sign-in form into a <section> and calls ready(ctx) once an admin is in. Already signed in: no form. */
  /* The sign-in form lives only on the admin hub (opts.login). Every other admin page sends you there and brings you back after. */
  function nextPath(){ var q=(location.search.match(/[?&]next=([^&]*)/)||[])[1]; if(!q) return ''; try{ q=decodeURIComponent(q); }catch(e){ return ''; } return /^[A-Za-z0-9_\-\/.]+\.html$|^[A-Za-z0-9_\-\/]+\/$/.test(q)&&q.indexOf('..')<0&&q.charAt(0)!=='/'?q:''; }
  function adminGate(sec, ready, opts){
    opts=opts||{};
    function go(ctx){ sec.hidden=true; ready(ctx); }
    adminOpen().then(function(o){ if(o) return go(o);
      if(!opts.login){ var rel=location.href.slice(ROOT.length).split(/[?#]/)[0]; if(rel&&rel.slice(-1)!=='/'&&!/\.html$/.test(rel)) rel+='.html'; location.replace(ROOT+'admin/'+(rel?'?next='+encodeURIComponent(rel):'')); return; }
      sec.hidden=false;
      sec.innerHTML='<h2>Admin sign-in</h2><p>Enter the admin passcode, your full name and your SP number. Your name and SP number are recorded with every save. You sign in once for all setup pages.</p>'
        +'<form autocomplete="off" style="display:flex;flex-direction:column;gap:14px"><div><label for="agP">Admin passcode</label><input type="password" id="agP" autocomplete="current-password"></div>'
        +'<div class="row"><div class="grow"><label for="agN">Full name</label><input type="text" id="agN" autocomplete="off" placeholder="First and last name"></div>'
        +'<div class="grow"><label for="agS">SP number</label><input type="text" id="agS" autocomplete="off" inputmode="numeric" placeholder="Your SP number"></div></div>'
        +'<p class="err" role="alert"></p><div class="row"><button type="submit">Sign in</button><a class="btn alt" href="'+ROOT+'">Home</a></div></form>';
      var f=sec.querySelector('form'), er=sec.querySelector('.err'), b=sec.querySelector('button[type=submit]');
      f.addEventListener('submit',function(e){ e.preventDefault(); er.textContent='Signing in…'; b.disabled=true;
        adminSignIn(sec.querySelector('#agP').value,sec.querySelector('#agN').value,sec.querySelector('#agS').value).then(function(o){ go(o); }).catch(function(x){ er.textContent=(x&&x.message)||String(x); b.disabled=false; });
      });
    });
  }
  /* Saves a text file to the repo with the autosave token; with no token, downloads it for the admin to upload. Returns a sentence to show. */
  async function saveFile(ctx, path, text, msg){
    var gh=ctx&&ctx.p&&ctx.p.gh;
    if(gh&&gh.token){ await ghPut(gh,path,text,msg+' ('+ctx.who+')'); return 'Saved'+(DEV_BRANCH&&isDev?' to the dev branch':'')+'. Pages pick it up within a minute or two.'; }
    var u=URL.createObjectURL(new Blob([text],{type:'application/json'})), a=document.createElement('a'); a.href=u; a.download=path.split('/').pop(); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(u);},4000);
    return 'Autosave is off, so the file was downloaded. Upload '+a.download+' to the '+path.split('/').slice(0,-1).join('/')+' folder in the repository.';
  }

  /* a finished test saves its result through PSSPVault.save: that call also marks the test as finished (kept here so it holds even if vault-save.js is an older copy) */
  (function(){
    var v=window.PSSPVault;
    function wrap(o){ if(o&&typeof o.save==='function'&&!o.__dts){ var f=o.save; o.save=function(){ try{ finish(); }catch(e){} return f.apply(this,arguments); }; o.__dts=1; } return o; }
    try{ Object.defineProperty(window,'PSSPVault',{configurable:true,get:function(){ return v; },set:function(x){ v=wrap(x); }}); if(v) wrap(v); }catch(e){}
  })();

  window.DTS={nextPath:nextPath,ROOT:ROOT,isDev:isDev,DEV_BRANCH:DEV_BRANCH,branchFor:branchFor,TIMEOUT_MIN:TIMEOUT_MIN,openPrivate:openPrivate,openBoth:openBoth,readData:readData,sealData:sealData,adminSession:adminSession,adminSignIn:adminSignIn,adminOpen:adminOpen,adminLock:adminLock,adminGate:adminGate,saveFile:saveFile,ghDelete:ghDelete,ghAppend:ghAppend,session:session,begin:begin,finish:finish,takeNote:takeNote,unlock:unlock,lock:lock,setTaker:setTaker,ghPut:ghPut};

  /* a small banner so nobody mistakes a preview copy for the live site */
  if(isDev){ document.addEventListener('DOMContentLoaded',function(){ var b=document.createElement('div'); b.textContent='Preview copy (dev). Not the live testing site.'; b.style.cssText='position:fixed;left:0;bottom:0;z-index:99999;background:#8A6410;color:#fff;font:600 11px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.06em;text-transform:uppercase;padding:3px 10px'; b.className='noprint'; document.body.appendChild(b); }); }
})();
