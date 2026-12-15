import { performance, monitorEventLoopDelay } from 'node:perf_hooks';

const MINUTE = 60000;
const routes = [
  [/^\/api\/admin\//,'Administration'], [/^\/api\/payments\//,'Paiements'],
  [/^\/api\/(login|register|verify|forgot|reset|logout|resend-verification)$/,'Comptes'],
  [/^\/api\/providers(?:\/[^/]+)?$/,'Annuaire'], [/^\/api\/jobs(?:\/[^/]+)?$/,'Demandes'],
  [/^\/api\/jobs\//,'Actions sur les demandes'], [/^\/api\/offers\//,'Messagerie'],
  [/^\/api\/(dashboard|workspace|me|profile|notifications)(?:\/|$)/,'Espace membre'],
  [/^\/api\/(payment-account|support|reviews)(?:\/|$)/,'Services']
];
export function createPerformance({ clock = Date.now, runtime = true } = {}) {
  const started = clock(), buckets = new Map(), browserBuckets = new Map(), delay = runtime ? monitorEventLoopDelay({resolution:20}) : null;
  delay?.enable();
  function record(path, duration, status) {
    if (!path.startsWith('/api/')) return;
    const minute = Math.floor(clock()/MINUTE);
    const route = routes.find(([pattern]) => pattern.test(path))?.[1] || 'Autres API';
    const key = minute + ':' + route;
    // Keep at most sixty minutes of fixed-size, route-level aggregates.
    const bucket = buckets.get(key) || {minute,route,count:0,errors:0,clientErrors:0,samples:[]};
    bucket.count++;
    if (status >= 500) bucket.errors++;
    else if (status >= 400) bucket.clientErrors++;
    const value = Math.max(0,Number(duration) || 0);
    if (bucket.samples.length < 256) bucket.samples.push(value);
    else {
      const index = Math.floor(Math.random() * bucket.count);
      if (index < 256) bucket.samples[index] = value;
    }
    buckets.set(key,bucket);
    // Pruning by minute is needed for compound keys.
    for (const [k,v] of buckets) if (v.minute <= minute - 60) buckets.delete(k);
  }
  function percentile(values, p, precision = 1) {
    if (!values.length) return null;
    const sorted = [...values].sort((a,b) => a-b);
    const scale=10 ** precision;
    return Math.round(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]*scale)/scale;
  }
  function recordBrowser(input) {
    if (!input || !['Accueil','Espace membre','Administration'].includes(input.page)) return false;
    const values = {};
    for (const [key,max] of Object.entries({load:120000,lcp:120000,cls:100,interaction:120000})) {
      if (typeof input[key] === 'number' && Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= max) values[key]=input[key];
    }
    if (!Object.keys(values).length) return false;
    const minute=Math.floor(clock()/MINUTE), key=minute + ':' + input.page;
    for (const [k,v] of browserBuckets) if (v.minute <= minute-60) browserBuckets.delete(k);
    const b=browserBuckets.get(key) || {minute,page:input.page,count:0,values:{}};
    b.count++;
    for (const [metric,value] of Object.entries(values)) {
      const sample=b.values[metric] || [];
      // Reservoir sampling keeps memory bounded under heavy traffic.
      b.seen ||= {};
      b.seen[metric]=(b.seen[metric] || 0)+1;
      if (sample.length < 256) sample.push(value);
      else { const i=Math.floor(Math.random()*b.seen[metric]); if (i<256) sample[i]=value; }
      b.values[metric]=sample;
    }
    browserBuckets.set(key,b); return true;
  }
  function browserSummary(minutes,minute) {
    for (const [k,v] of browserBuckets) if (v.minute <= minute-60) browserBuckets.delete(k);
    const selected=[...browserBuckets.values()].filter(b=>b.minute>minute-minutes && b.minute<=minute);
    return [...new Set(selected.map(b=>b.page))].map(page => {
      const rows=selected.filter(b=>b.page===page);
      const result={page,visits:rows.reduce((n,b)=>n+b.count,0)};
      for (const key of ['load','lcp','cls','interaction']) {
        const values=rows.flatMap(b=>b.values[key] || []);
        result[key]={p75:percentile(values,.75,key==='cls'?3:1),samples:values.length};
      }
      return result;
    });
  }
  function summarize(minutes = 15) {
    minutes = minutes === 60 ? 60 : 15;
    const minute = Math.floor(clock()/MINUTE);
    for (const [k,v] of buckets) if (v.minute <= minute - 60) buckets.delete(k);
    const selected = [...buckets.values()].filter(b => b.minute > minute - minutes && b.minute <= minute);
    const aggregate = values => {
      const samples = values.flatMap(b => b.samples);
      return {requests:values.reduce((n,b) => n+b.count,0), errors:values.reduce((n,b) => n+b.errors,0),
        clientErrors:values.reduce((n,b) => n+b.clientErrors,0), p50:percentile(samples,.5), p95:percentile(samples,.95)};
    };
    const total = aggregate(selected);
    const series = Array.from({length:minutes},(_,i) => {
      const m = minute - minutes + 1 + i;
      return {time:new Date(m*MINUTE).toISOString(),...aggregate(selected.filter(b => b.minute === m))};
    });
    const byRoute = [...new Set(selected.map(b => b.route))].map(route => ({route,...aggregate(selected.filter(b => b.route === route))}))
      .sort((a,b) => b.requests-a.requests);
    const memory = process.memoryUsage();
    const loopP95 = delay && delay.count > 0 ? Math.round(delay.percentile(95)/1e5)/10 : null;
    const heapPercent = Math.round(memory.heapUsed / memory.heapTotal * 100);
    const alerts = [];
    if (total.requests >= 20 && total.errors/total.requests >= .05) alerts.push({level:'warning',label:'Taux d’erreurs serveur supérieur ou égal à 5 %'});
    if (total.p95 !== null && total.p95 > 750) alerts.push({level:'warning',label:'Latence API p95 supérieure à 750 ms'});
    if (loopP95 !== null && loopP95 > 100) alerts.push({level:'warning',label:'Boucle événementielle p95 supérieure à 100 ms'});
    if (heapPercent >= 85) alerts.push({level:'warning',label:'Mémoire JavaScript utilisée à 85 % ou plus'});
    const browser=browserSummary(minutes,minute);
    for (const row of browser) {
      if (row.lcp.samples >= 20 && row.lcp.p75 > 2500) alerts.push({level:'warning',label:row.page + ' · LCP p75 supérieur à 2 500 ms'});
      if (row.cls.samples >= 20 && row.cls.p75 > .1) alerts.push({level:'warning',label:row.page + ' · Décalage visuel p75 supérieur à 0,1'});
    }
    return {minutes,startedAt:new Date(started).toISOString(),uptimeSeconds:Math.floor((clock()-started)/1000),
      ...total,series,byRoute,alerts,browser,runtime:{heapPercent,heapMB:Math.round(memory.heapUsed/1048576),
        rssMB:Math.round(memory.rss/1048576),loopP95,loopUtilization:runtime ? Math.round(performance.eventLoopUtilization().utilization*100) : null}};
  }
  function observe(req,res,path) {
    if (!path.startsWith('/api/')) return;
    const start = performance.now();
    let recorded = false;
    const finish = status => { if (!recorded) { recorded=true; record(path,performance.now()-start,status); } };
    res.once('finish',() => finish(res.statusCode));
    res.once('close',() => finish(res.writableFinished ? res.statusCode : 499));
  }
  return {record,recordBrowser,summarize,observe,close:() => delay?.disable()};
}
