/* PSSP Digital Testing Site: turns a finished report into a PDF file, laid out like the printed report.
   DTSPDF.save(htmlDocumentString, 'file-name.pdf') -> Promise. The two libraries (html2canvas, jsPDF) sit in this folder and load the first time a PDF is made. */
(function(){
  'use strict';
  var BASE=new URL('.',document.currentScript.src).href, libs=null;
  var PAGE_W=816, MARGIN_X=48;            /* the report is laid out 8.5 in wide (96 px per inch), 0.5 in side margins */
  var PAGE_H_IN=11, MARGIN_Y_IN=0.45;     /* US Letter, with a margin above and below on every page */

  function load(src){ return new Promise(function(ok,no){ var s=document.createElement('script'); s.src=BASE+src; s.onload=ok; s.onerror=function(){ no(new Error('Could not load '+src)); }; document.head.appendChild(s); }); }
  function ready(){
    if(!libs) libs=Promise.all([window.html2canvas?0:load('html2canvas.min.js?v=1'), (window.jspdf&&window.jspdf.jsPDF)?0:load('jspdf.umd.min.js?v=1')]).catch(function(e){ libs=null; throw e; });
    return libs;
  }

  /* where each page of the report ends: never in the middle of a table row, a signature block or a heading.
     Measured on the same copy of the page that gets drawn, so the cuts land exactly where the rows are. */
  function measure(doc){
    var win=doc.defaultView, keep=[], forced=[];
    [].forEach.call(doc.querySelectorAll('tr,li,.sig,.sc,.rhead,h1,h2,h3,figure,img,.arv,.revinfo,.autonote'),function(el){
      var r=el.getBoundingClientRect(); if(r.height>0) keep.push({t:r.top,b:r.bottom,head:/^H[1-3]$/.test(el.tagName)});
    });
    [].forEach.call(doc.querySelectorAll('*'),function(el){
      var c=win.getComputedStyle(el), bb=c.breakBefore||c.pageBreakBefore;
      if(bb==='page'||bb==='always'||bb==='left'||bb==='right') forced.push(el.getBoundingClientRect().top);
    });
    var bottom=0; [].forEach.call(doc.body.children,function(el){ var r=el.getBoundingClientRect(); if(r.height>0&&r.bottom>bottom) bottom=r.bottom; });
    return {keep:keep,forced:forced,bottom:bottom};
  }
  function plan(m,total,pageH){
    var keep=m.keep.filter(function(k){ return k.b-k.t<pageH; }), forced=m.forced, out=[], y=0, guard=0;
    while(y<total-1&&guard++<200){
      var end=Math.min(y+pageH,total);
      if(end<total){
        forced.forEach(function(t){ if(t>y+40&&t<end) end=t; });
        keep.forEach(function(k){ if(k.t>y+40&&k.t<end&&k.b>end) end=Math.min(end,k.t); });
        keep.forEach(function(k){ if(k.head&&k.t>y+40&&k.b>end-48&&k.t<end) end=Math.min(end,k.t); });   /* a heading never sits alone at the foot of a page */
      }
      if(end<=y+40) end=Math.min(y+pageH,total);
      out.push([y,end]); y=end;
    }
    return out;
  }

  function save(docHtml, filename){
    return ready().then(function(){ return new Promise(function(ok,no){
      var f=document.createElement('iframe'); f.setAttribute('aria-hidden','true'); f.tabIndex=-1;
      f.style.cssText='position:fixed;left:-12000px;top:0;width:'+PAGE_W+'px;height:1200px;border:0;background:#fff';
      function done(err,v){ try{ f.remove(); }catch(e){} if(err) no(err); else ok(v); }
      f.onload=function(){
        if(f.__run) return; try{ if(f.contentWindow.location.href!=='about:srcdoc') return; }catch(e){ return; } f.__run=1;   /* ignore the empty page the frame opens with */
        try{
          var d=f.contentDocument, st=d.createElement('style');
          /* same plain white page the printed report uses */
          st.textContent='html,body{background:#fff!important;color:#000;margin:0!important}body{box-sizing:border-box;width:'+PAGE_W+'px;padding:0 '+MARGIN_X+'px!important;max-width:none!important}';
          d.head.appendChild(st);
          /* use the print rules, as the printed report does: print-only rules apply, screen-only rules stop */
          [].forEach.call(d.styleSheets,function(sh){ var rules; try{ rules=sh.cssRules; }catch(e){ return; }
            [].forEach.call(rules,function(r){ if(r.type===4&&r.media){ var m=r.media.mediaText||''; if(/print/i.test(m)&&!/not\s+print/i.test(m)) r.media.mediaText='all'; else if(/screen/i.test(m)) r.media.mediaText='not all'; } }); });
          var ft=(d.fonts&&d.fonts.ready)||Promise.resolve();
          Promise.race([ft,new Promise(function(r){ setTimeout(r,2500); })]).then(function(){
            f.style.height=Math.max(d.documentElement.scrollHeight,d.body.scrollHeight)+'px';
            var SC=2, pageH=Math.floor((PAGE_H_IN-2*MARGIN_Y_IN)*96), meas=null;
            return window.html2canvas(d.body,{scale:SC,backgroundColor:'#ffffff',useCORS:true,logging:false,windowWidth:PAGE_W,scrollX:0,scrollY:0,
              onclone:function(cd){ try{ meas=measure(cd); }catch(e){} }}).then(function(cv){
              var m0=meas||measure(d), total=Math.min(cv.height/SC, m0.bottom>0?Math.ceil(m0.bottom)+24:cv.height/SC), cuts=plan(m0,total,pageH);
              if(window.DTSPDF&&window.DTSPDF.debug) console.log('cuts',JSON.stringify(cuts),'total',total);
              var pdf=new window.jspdf.jsPDF({unit:'in',format:'letter',orientation:'portrait'}), wIn=8.5, k=wIn/PAGE_W;
              cuts.forEach(function(c,i){
                var h=Math.round((c[1]-c[0])*SC), sub=document.createElement('canvas'); sub.width=cv.width; sub.height=h;
                var g=sub.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,sub.width,h); g.drawImage(cv,0,Math.round(c[0]*SC),cv.width,Math.min(h,cv.height-Math.round(c[0]*SC)),0,0,cv.width,Math.min(h,cv.height-Math.round(c[0]*SC)));
                if(i) pdf.addPage('letter','portrait');
                pdf.addImage(sub.toDataURL('image/jpeg',0.93),'JPEG',0,MARGIN_Y_IN,wIn,(c[1]-c[0])*k);
              });
              if(window.DTSPDF&&window.DTSPDF.debug) console.log('canvas',cv.width,cv.height); pdf.save(filename); done(null,true);
            });
          }).catch(done);
        }catch(e){ done(e); }
      };
      document.body.appendChild(f); f.srcdoc=docHtml;
    }); });
  }
  window.DTSPDF={save:save};
})();
