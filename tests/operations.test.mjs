import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac,randomUUID } from 'node:crypto';
import { mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.mjs';
import { platformBillingProfile } from '../server/billing.mjs';
import { createNotificationDelivery } from '../server/notifications.mjs';

const password='MotDePasseDeTest123!';
const business={legalName:'Mon intervenant Test',legalForm:'SAS',registeredOffice:'10 rue Exemple, 75001 Paris',siren:'987654321'};
const platform=()=>platformBillingProfile(business,{capital:'1 000 €',registration:'RCS Paris',
  vatMode:'vat',vatNumber:'FRXX987654321',discountTerms:'Néant',lateTerms:'Trois fois le taux d’intérêt légal',
  commissionTaxTreatment:'included',commissionVatBps:2000});
const profile={legalForm:'EI',vatMode:'vat',vatNumber:'FRXX123456789',discountTerms:'Néant',
  lateTerms:'Trois fois le taux d’intérêt légal',mandate:true};

test('facturation, réservations, litiges et pilotage de bout en bout',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nokto-operations-')),dbPath=join(dir,'test.sqlite'),mail=[];
  const sessions=new Map(),refunds=new Map();let serial=0,refundCalls=0;
  const stripe=async(url,options)=>{
    const path=new URL(url).pathname.replace('/v1/',''),fields=new URLSearchParams(options.body);
    let data;
    if(path==='accounts') data={id:'acct_test1'};
    else if(path.startsWith('accounts/'))data={payouts_enabled:true,capabilities:{transfers:'active'}};
    else if(path==='account_links')data={url:'https://connect.stripe.com/test'};
    else if(path==='checkout/sessions'){
      const id='cs_test'+(++serial);
      data={id,url:'https://checkout.stripe.com/test',reference:fields.get('client_reference_id'),
        amount:Number(fields.get('line_items[0][price_data][unit_amount]'))};
      sessions.set(id,data);
    } else if(path==='refunds'){
      refundCalls++;
      assert.equal(fields.get('reverse_transfer'),'true');
      assert.equal(fields.get('refund_application_fee'),'true');
      assert.match(options.headers['Idempotency-Key'],/^nokto-refund-/);
      data={id:'re_test1',payment_intent:fields.get('payment_intent'),amount:Number(fields.get('amount')),
        metadata:{nokto_dispute:fields.get('metadata[nokto_dispute]')},status:'pending'};
      refunds.set(data.id,data);
    } else if(path.startsWith('refunds/'))data=refunds.get(path.split('/')[1]);
    else throw new Error('Stripe inattendu '+path);
    return {ok:true,json:async()=>data};
  };
  const server=await createApp({dbPath,notificationWorker:false,platformBilling:platform(),mailer:async m=>mail.push(m),
    paymentOptions:{secretKey:'sk_test_mock',webhookSecret:'whsec_mock',fetcher:stripe}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const call=async(path,{method='GET',body,cookie}={})=>{
    const headers={};
    if(method!=='GET'){headers.Origin=origin;headers['Content-Type']='application/json';}
    if(cookie)headers.Cookie=cookie;
    const r=await fetch(origin+'/api'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const type=r.headers.get('content-type') || '';
    return {status:r.status,data:type.includes('application/pdf')?Buffer.from(await r.arrayBuffer()):await r.json(),
      cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const post=(path,body,user)=>call(path,{method:'POST',body,cookie:user?.cookie});
  async function register(name,extra={}){
    const r=await post('/register',{name,city:'Paris',email:name+'@example.org',password,trades:[],...extra});
    assert.equal(r.status,201);
    const token=mail.at(-1).body.match(/#verify=([a-f0-9]{64})/)[1];
    assert.equal((await post('/verify',{token,password})).status,200);
    return {id:r.data.member.id,cookie:r.cookie};
  }
  async function webhook(type,object,eventId){
    const body=JSON.stringify({id:eventId,type,data:{object}}),t=Math.floor(Date.now()/1000);
    const sig=createHmac('sha256','whsec_mock').update(t+'.'+body).digest('hex');
    return fetch(origin+'/api/payments/webhook',{method:'POST',headers:{'stripe-signature':'t='+t+',v1='+sig},body});
  }
  try{
    const owner=await register('Demandeur',{kind:'professionnel',businessName:'Société cliente',
      businessAddress:'20 rue Cliente, Paris',siret:'23456789012345'});
    const provider=await register('Artisan',{kind:'professionnel',businessName:'Atelier Test',
      businessAddress:'10 rue Artisan, Paris',siret:'12345678901234',trades:['Plomberie']});
    const outsider=await register('Autre'),admin=await register('Admin');
    const seed=new DatabaseSync(dbPath);
    try{seed.prepare('INSERT INTO admin_members VALUES (?,?)').run(admin.id,new Date().toISOString());}finally{seed.close();}
    const elevated=await post('/admin/elevate',{password},admin);
    assert.equal(elevated.status,200);admin.cookie+='; '+elevated.cookie;
    assert.equal((await post('/payment-account',{},provider)).status,200);
    const job={category:'Plomberie',city:'Paris',title:'Réparer un robinet',description:'Remplacer le robinet de la cuisine.'};
    const createJob=async()=>{
      const j=await post('/jobs',job,owner);assert.equal(j.status,201);
      const offer=await post('/jobs/'+j.data.id+'/offers',{message:'Intervention avec main-d’œuvre.',
        formulas:[{label:'Standard',days:1,taxBps:2000,lines:[{label:'Main-d’œuvre',billingUnit:'prestation',
          quantityMilli:1000,unitCents:10000}]}]},provider);
      assert.equal(offer.status,201);
      const quote=await call('/jobs/'+j.data.id+'/quotes',{cookie:owner.cookie});
      return {id:j.data.id,offer:offer.data.id,option:quote.data.offers[0].formulas[0].id};
    };
    const j1=await createJob(),j2=await createJob();
    const select=j=>post('/jobs/'+j.id+'/select',{offerId:j.offer,optionId:j.option,extras:[]},owner);
    assert.equal((await select(j1)).status,409);
    assert.equal((await post('/billing/profile',profile,provider)).status,200);
    assert.equal((await select(j1)).status,409);
    assert.equal((await post('/billing/profile',{...profile,vatNumber:'FRXX234567890',mandate:false},owner)).status,200);
    assert.equal((await select(j1)).status,200);assert.equal((await select(j2)).status,200);
    const start=new Date(Date.now()+2*86400000);start.setUTCSeconds(0,0);
    const ends=new Date(start.getTime()+3*3600000);
    const slot={startsAt:start.toISOString(),endsAt:ends.toISOString()};
    assert.equal((await post('/calendar',slot,outsider)).status,403);
    const added=await post('/calendar',slot,provider);assert.equal(added.status,201);
    assert.equal((await post('/calendar',slot,provider)).status,409);
    assert.equal((await post('/jobs/'+j1.id+'/booking',{slotId:added.data.id,startsAt:slot.startsAt,durationMinutes:60},owner)).status,403);
    async function pay(j){
      const r=await post('/jobs/'+j.id+'/checkout',{},owner);assert.equal(r.status,200);
      const session=[...sessions.values()].at(-1);
      const obj={id:session.id,client_reference_id:session.reference,payment_status:'paid',amount_total:session.amount,
        currency:'eur',payment_intent:'pi_test'+serial};
      assert.equal((await webhook('checkout.session.completed',obj,'evt_paid'+serial)).status,200);
      assert.equal((await webhook('checkout.session.completed',obj,'evt_paid'+serial)).status,200);
    }
    await pay(j1);await pay(j2);
    const docs=await call('/billing/documents',{cookie:owner.cookie});
    assert.equal(docs.data.items.length,2);
    assert.ok(docs.data.items.every(d=>d.kind==='advance'));
    const providerDocs=(await call('/billing/documents',{cookie:provider.cookie})).data.items;
    assert.equal(providerDocs.filter(d=>d.kind==='commission').length,2);
    const doc=docs.data.items[0];
    const pdf=await call('/billing/documents/'+doc.id,{cookie:owner.cookie});
    assert.equal(pdf.status,200);assert.equal(pdf.data.subarray(0,8).toString(),'%PDF-1.4');
    const again=await call('/billing/documents/'+doc.id,{cookie:owner.cookie});
    assert.deepEqual(pdf.data,again.data);
    assert.equal((await call('/billing/documents/'+doc.id,{cookie:outsider.cookie})).status,404);
    assert.equal((await call('/billing/documents/'+providerDocs.find(d=>d.kind==='commission').id,{cookie:owner.cookie})).status,404);
    const available=await call('/jobs/'+j1.id+'/booking?duration=60',{cookie:owner.cookie});
    assert.ok(available.data.options.length>1);
    assert.equal((await call('/jobs/'+j1.id+'/booking?duration=60',{cookie:outsider.cookie})).status,404);
    const booking={slotId:added.data.id,startsAt:slot.startsAt,durationMinutes:60};
    assert.equal((await post('/jobs/'+j1.id+'/booking',booking,provider)).status,403);
    assert.equal((await post('/jobs/'+j1.id+'/booking',booking,owner)).status,200);
    assert.equal((await post('/jobs/'+j2.id+'/booking',booking,owner)).status,409);
    assert.equal((await post('/calendar/'+added.data.id+'/remove',{},provider)).status,409);
    assert.equal((await post('/jobs/'+j1.id+'/booking/cancel',{},outsider)).status,404);
    assert.equal((await post('/jobs/'+j1.id+'/booking/cancel',{},provider)).status,200);
    assert.equal((await post('/jobs/'+j2.id+'/booking',booking,owner)).status,200);
    const reason='La prestation nécessite un remboursement partiel après vérification.';
    assert.equal((await post('/jobs/'+j1.id+'/dispute',{reason},outsider)).status,404);
    const opened=await post('/jobs/'+j1.id+'/dispute',{reason},owner);assert.equal(opened.status,201);
    assert.equal((await post('/jobs/'+j1.id+'/dispute',{reason},provider)).status,409);
    const decision={decision:'refund',amount:6000,reason:'Décision après examen des éléments.'};
    const decisionPath='/admin/disputes/'+opened.data.id+'/decision';
    assert.equal((await post(decisionPath,decision,owner)).status,403);
    assert.equal((await post(decisionPath,{...decision,amount:12001},admin)).status,400);
    const approved=await post(decisionPath,decision,admin);
    assert.equal(approved.status,200);assert.equal(approved.data.status,'refund_pending');assert.equal(refundCalls,1);
    assert.equal((await post(decisionPath,decision,admin)).status,409);
    const refund={...refunds.get('re_test1'),status:'succeeded'};
    assert.equal((await webhook('refund.updated',refund,'evt_refund1')).status,200);
    assert.equal((await webhook('refund.updated',refund,'evt_refund1')).status,200);
    assert.equal((await call('/jobs/'+j1.id+'/dispute',{cookie:provider.cookie})).data.dispute.status,'refunded');
    assert.equal((await post('/jobs/'+j1.id+'/complete',{},owner)).status,200);
    const ownerDocs=(await call('/billing/documents',{cookie:owner.cookie})).data.items;
    assert.equal(ownerDocs.filter(d=>d.kind==='credit').length,1);
    assert.equal(ownerDocs.filter(d=>d.kind==='final').length,1);
    const pDocs=(await call('/billing/documents',{cookie:provider.cookie})).data.items;
    assert.equal(pDocs.filter(d=>d.kind==='commission-credit').length,1);
    const metrics=await call('/admin/market?days=30',{cookie:admin.cookie});
    assert.equal(metrics.status,200);assert.equal(metrics.data.finance.gross,24000);
    assert.equal(metrics.data.finance.refunds,6000);assert.equal(metrics.data.finance.feeRefunds,1200);
    assert.equal(metrics.data.operations.upcomingBookings,1);
    assert.equal((await call('/admin/market',{cookie:owner.cookie})).status,403);
    const audit=(await call('/admin/list?section=audit',{cookie:admin.cookie})).data.items;
    assert.ok(audit.some(a=>a.action==='refund-dispute'));
  }finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});

test('envois persistants, échec et relance',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY,email TEXT,verified_at TEXT,suspended_at TEXT);
    CREATE TABLE notifications(id TEXT PRIMARY KEY,body TEXT,created_at TEXT);
    INSERT INTO members VALUES ('m','test@example.org','2026-01-01',NULL);
    INSERT INTO notifications VALUES ('n','Votre devis a été choisi.','2026-01-01');`);
  let fail=true;const sent=[];
  const delivery=createNotificationDelivery({db,enabled:false,origin:'https://example.org',sendMail:async m=>{
    if(fail)throw Error('Indisponible');sent.push(m);
  }});
  try{
    delivery.enqueue('n','m');delivery.enqueue('n','m');
    for(let i=0;i<8;i++){db.exec('UPDATE notification_outbox SET next_at=0');await delivery.flush();}
    assert.equal(delivery.stats().failed,1);
    const id=delivery.failures()[0].id;assert.equal(delivery.retry(id),1);
    fail=false;await delivery.flush();await delivery.flush();
    assert.equal(delivery.stats().delivered,1);assert.equal(sent.length,1);
    assert.match(sent[0].idempotencyKey,/^nokto-notification-/);
    assert.match(sent[0].body,/https:\/\/example.org\/espace.html/);
    assert.equal(delivery.retry(id),0);
  }finally{delivery.close();db.close();}
});

test('configuration fiscale de la commission explicite',()=>{
  assert.equal(platform().commissionVatBps,2000);
  assert.throws(()=>platformBillingProfile(business,{...profile,capital:'1000',commissionTaxTreatment:'',commissionVatBps:2000}));
  assert.throws(()=>platformBillingProfile(business,{...profile,capital:'1000',commissionTaxTreatment:'included',commissionVatBps:null}));
});
