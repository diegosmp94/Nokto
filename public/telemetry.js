'use strict';
// First-party, aggregate-only measurements. No URL parameters, identifiers or message contents.
(() => {
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true || !('PerformanceObserver' in window)) return;
  const page=location.pathname==='/admin.html'?'Administration':location.pathname==='/espace.html'?'Espace membre':'Accueil';
  const values={page}, observers=[];
  const supported=PerformanceObserver.supportedEntryTypes || [];
  function observe(type,callback,options={}) {
    if (!supported.includes(type)) return false;
    try {
      const o=new PerformanceObserver(list=>{ for (const entry of list.getEntries()) callback(entry); });
      o.observe({type,buffered:true,...options}); observers.push(o); return true;
    } catch { return false; }
  }
  observe('largest-contentful-paint',e=>{ values.lcp=e.startTime; });
  let first=0,last=0,session=0;
  if (observe('layout-shift',e=>{
    if (e.hadRecentInput) return;
    if (!first || e.startTime-last>1000 || e.startTime-first>5000) { first=e.startTime; session=0; }
    last=e.startTime; session+=e.value; values.cls=Math.max(values.cls || 0,session);
  })) values.cls=0;
  observe('event',e=>{ if (e.interactionId) values.interaction=Math.max(values.interaction || 0,e.duration); },{durationThreshold:16});
  const readLoad=()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    if (nav && nav.loadEventEnd>0) values.load=nav.loadEventEnd;
  };
  if (document.readyState==='complete') setTimeout(readLoad,0);
  else window.addEventListener('load',()=>setTimeout(readLoad,0),{once:true});
  let sent=false;
  function send() {
    if (sent) return;
    readLoad();
    for (const o of observers) for (const e of o.takeRecords()) {
      // Buffered entries may still be pending at pagehide.
      if (e.entryType==='largest-contentful-paint') values.lcp=e.startTime;
      if (e.entryType==='event' && e.interactionId) values.interaction=Math.max(values.interaction || 0,e.duration);
      if (e.entryType==='layout-shift' && !e.hadRecentInput) {
        if (!first || e.startTime-last>1000 || e.startTime-first>5000) { first=e.startTime; session=0; }
        last=e.startTime; session+=e.value; values.cls=Math.max(values.cls || 0,session);
      }
    }
    if (Object.keys(values).length<2) return;
    sent=true;
    fetch('/api/telemetry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values),
      credentials:'omit',keepalive:true}).catch(()=>{});
  }
  document.addEventListener('visibilitychange',()=>{ if (document.visibilityState==='hidden') send(); });
  window.addEventListener('pagehide',send);
})();
