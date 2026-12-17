import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createApp } from '../server/app.mjs';

const execute = promisify(execFile);
const password = 'MotDePasseDeTest123!';
test('console administrateur, contrôle des droits et journal', async () => {
  const dir = await mkdtemp(join(tmpdir(),'nokto-admin-'));
  const dbPath = join(dir,'test.sqlite'), mail = [];
  const server = await createApp({dbPath,mailer:async m => mail.push(m)});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const call = async (path,{method='GET',body,cookie}={}) => {
    const headers = {};
    if (method !== 'GET') { headers.Origin=origin; headers['Content-Type']='application/json'; }
    if (cookie) headers.Cookie=cookie;
    const r = await fetch(origin + '/api' + path,{method,headers,body:body === undefined ? undefined : JSON.stringify(body)});
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const post = (path,body,cookie) => call(path,{method:'POST',body,cookie});
  async function register(name,extra={}) {
    const r=await post('/register',{name,city:'Paris',email:name+'@example.org',password,trades:[],...extra});
    assert.equal(r.status,201);
    const token=mail.at(-1).body.match(/#verify=([a-f0-9]{64})/)[1];
    assert.equal((await post('/verify',{token,password})).status,200);
    return {id:r.data.member.id,cookie:r.cookie};
  }
  const access = (...args) => execute(process.execPath,['server/admin-access.mjs',...args],{env:{...process.env,REQUEST_DB:dbPath}});
  try {
    assert.equal((await fetch(origin + '/admin.html')).status,200);
    const admin=await register('Admin');
    const provider=await register('Artisan',{kind:'professionnel',businessName:'Atelier Test',businessAddress:'10 rue Test',siret:'12345678901234',trades:['Plomberie']});
    const client=await register('Client');
    assert.equal((await call('/admin/session',{cookie:admin.cookie})).data.eligible,false);
    assert.equal((await post('/admin/elevate',{password},client.cookie)).status,403);
    await access('grant','Admin@example.org');
    assert.equal((await call('/admin/session',{cookie:admin.cookie})).data.eligible,true);
    assert.equal((await call('/admin/overview',{cookie:admin.cookie})).status,403);
    assert.equal((await call('/admin/performance',{cookie:client.cookie})).status,403);
    assert.equal((await post('/admin/elevate',{password:'incorrect'},admin.cookie)).status,401);
    const elevated=await post('/admin/elevate',{password},admin.cookie);
    assert.equal(elevated.status,200);
    const cookie=admin.cookie + '; ' + elevated.cookie;
    assert.equal((await call('/admin/session',{cookie})).data.elevated,true);
    assert.equal((await call('/admin/catalog',{cookie:client.cookie})).status,403);
    assert.equal((await post('/admin/catalog',{operation:'add',name:'Serrurerie',reason:'Nouveau métier'},cookie)).status,200);
    assert.ok((await call('/categories')).data.includes('Serrurerie'));
    assert.equal((await post('/admin/catalog',{operation:'add',name:'serrurerie',reason:'Nouveau métier'},cookie)).status,409);
    assert.equal((await post('/admin/catalog',{operation:'disable',name:'Serrurerie',reason:'Maintenance'},cookie)).status,200);
    assert.ok(!(await call('/categories')).data.includes('Serrurerie'));
    assert.equal((await post('/admin/catalog',{operation:'enable',name:'Serrurerie',reason:'Reprise du service'},cookie)).status,200);
    assert.equal((await post('/discovery/event',{event:'search'})).status,200);
    assert.equal((await call('/admin/conversions?days=7',{cookie})).data.counts.search,1);
    assert.equal((await call('/admin/conversions',{cookie:client.cookie})).status,403);
    assert.equal((await call('/admin/list?section=review_queue',{cookie})).status,200);
    const overview=await call('/admin/overview',{cookie});
    assert.equal(overview.status,200); assert.equal(overview.data.pendingProviders,1);
    assert.equal(overview.data.series.length,14);
    const performance=await call('/admin/performance?minutes=60',{cookie});
    assert.equal(performance.status,200); assert.equal(performance.data.technical.series.length,60);
    assert.equal(performance.data.business.total,0);
    const pricing=await call('/admin/pricing',{cookie});
    assert.equal(pricing.status,200); assert.deepEqual(pricing.data.quotes,[]);
    assert.equal((await call('/admin/pricing',{cookie:client.cookie})).status,403);
    assert.equal((await post('/telemetry',{page:'Accueil',load:400,lcp:950,cls:.02})).status,200);
    assert.equal((await post('/telemetry',{page:'inconnue',load:400})).status,400);
    const measured=await call('/admin/performance',{cookie});
    assert.equal(measured.data.technical.browser[0].lcp.p75,950);
    for (const section of ['providers','members','jobs','reports','reviews','tickets','payments','audit']) {
      const r=await call('/admin/list?section='+section,{cookie});
      assert.equal(r.status,200,section); assert.ok(Array.isArray(r.data.items));
    }
    const action = (action,targetId,reason='Vérification effectuée') => post('/admin/actions',{action,targetId,reason},cookie);
    assert.equal((await action('approve-provider',provider.id,'non')).status,400);
    assert.equal((await action('approve-provider',provider.id)).status,200);
    assert.equal((await call('/admin/list?section=providers&status=approved&q=atelier',{cookie})).data.items.length,1);
    assert.equal((await action('suspend-member',admin.id)).status,403);
    assert.equal((await action('suspend-member',client.id)).status,200);
    assert.equal((await call('/dashboard',{cookie:client.cookie})).status,401);
    assert.equal((await post('/login',{email:'Client@example.org',password})).status,403);
    assert.equal((await action('restore-member',client.id)).status,200);
    const restored=await post('/login',{email:'Client@example.org',password});
    assert.equal(restored.status,200);
    assert.equal((await post('/jobs',{category:'Plomberie',city:'Paris',title:'Changer un robinet',description:'Remplacer un robinet de cuisine.'},restored.cookie)).status,403);
    const requester=await register('Demandeur',{kind:'professionnel',businessName:'Société Test',businessAddress:'Paris',siret:'12345678901235'});
    const job=await post('/jobs',{category:'Plomberie',city:'Paris',title:'Changer un robinet',description:'Remplacer un robinet de cuisine.'},requester.cookie);
    assert.equal(job.status,201);
    const workspace=await call('/workspace',{cookie:provider.cookie});
    assert.equal(workspace.status,200);
    assert.ok(workspace.data.opportunities.some(j=>j.id===job.data.id));
    assert.equal((await call('/workspace')).status,401);
    assert.equal((await post('/jobs/'+job.data.id+'/offers',{price:100,message:'Disponible demain pour intervenir.'},provider.cookie)).status,201);
    const afterOffer=await call('/workspace',{cookie:provider.cookie});
    assert.equal(afterOffer.data.providerStats.sent,1);
    assert.equal(afterOffer.data.opportunities.some(j=>j.id===job.data.id),false);
    const metrics=await call('/admin/performance',{cookie});
    assert.equal(metrics.data.business.total,1);
    assert.equal(metrics.data.business.answered,1);
    const seed=new DatabaseSync(dbPath);
    try {
      for (let i=0;i<4;i++) {
        const memberId=randomUUID(), time=new Date().toISOString();
        seed.prepare('INSERT INTO members (id,email,password,name,city,trades,created_at,verified_at,kind) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(memberId,'seed'+i+'@example.org','test','Démo','Paris','["Plomberie"]',time,time,'professionnel');
        seed.prepare('INSERT INTO offers (id,job_id,member_id,price,price_cents,message,created_at) VALUES (?,?,?,?,?,?,?)')
          .run(randomUUID(),job.data.id,memberId,110+i,11000+i*100,'Proposition de test',time);
      }
    } finally { seed.close(); }
    const distribution=await call('/admin/pricing',{cookie});
    assert.equal(distribution.status,200); assert.equal(distribution.data.quotes[0].providers,5);
    assert.equal(distribution.data.quotes[0].n,5);
    assert.ok(metrics.data.technical.requests>0);
    assert.equal((await action('hide-job',job.data.id)).status,200);
    assert.equal((await action('restore-job',job.data.id)).status,200);
    assert.equal((await post('/support',{email:'client@example.org',category:'aide',body:'Question de test pour assistance.'})).status,201);
    const ticket=(await call('/admin/list?section=tickets',{cookie})).data.items[0];
    assert.equal((await action('close-ticket',ticket.id)).status,200);
    const audit=(await call('/admin/list?section=audit',{cookie})).data.items;
    assert.ok(audit.some(a => a.action === 'approve-provider' && a.reason === 'Vérification effectuée'));
    assert.equal((await post('/admin/lock',{},cookie)).status,200);
    assert.equal((await call('/admin/overview',{cookie})).status,403);
    await access('revoke','Admin@example.org');
    assert.equal((await call('/admin/session',{cookie:admin.cookie})).data.eligible,false);
  } finally { await new Promise(resolve => server.close(resolve)); await rm(dir,{recursive:true,force:true}); }
});
