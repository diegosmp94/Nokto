import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { createMailer } from '../server/mail.mjs';

const password = 'MotDePasseDeTest123!';
test('comptes, recherche, demandes et confidentialité', async () => {
  const mail = [];
  let checkoutFields;
  const stripe = async (url, options) => {
    let data;
    if (url.endsWith('/accounts')) data = { id:'acct_test123' };
    else if (url.includes('/accounts/')) data = { payouts_enabled:true, capabilities:{ transfers:'active' } };
    else if (url.endsWith('/account_links')) data = { url:'https://connect.stripe.com/setup/test' };
    else if (url.endsWith('/checkout/sessions')) {
      checkoutFields = new URLSearchParams(options.body);
      data = { id:'cs_test123', url:'https://checkout.stripe.com/test' };
    } else throw new Error('Unexpected Stripe call');
    return { ok:true, json:async () => data };
  };
  const server = await createApp({ dbPath:':memory:', mailer:async message => { mail.push(message); },
    paymentOptions:{ secretKey:'sk_test_mock', webhookSecret:'whsec_mock', fetcher:stripe } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(path, { method = 'GET', body, cookie, from = origin } = {}) {
    const headers = {};
    if (method !== 'GET') { headers.Origin = from; headers['Content-Type'] = 'application/json'; }
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(origin + '/api' + path, { method, headers, body:body === undefined ? undefined : JSON.stringify(body) });
    return { status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0] };
  }
  const post = (path, body, who) => call(path, { method:'POST', body, cookie:who?.cookie });
  async function register(name, trades = [], city = 'Paris', extra = {}) {
    const r = await post('/register', { name, city, email:name + '@example.org', password, trades, ...extra });
    assert.equal(r.status, 201);
    assert.equal(r.data.member.verified, false);
    const token = mail.at(-1).body.match(/#verify=([a-f0-9]{64})/)[1];
    assert.equal((await post('/verify', { token, password:'incorrect' })).status, 400);
    assert.equal((await post('/verify', { token, password })).status, 200);
    assert.equal((await post('/verify', { token, password })).status, 400);
    return { id:r.data.member.id, cookie:r.cookie };
  }
  try {
    assert.equal((await fetch(origin + '/healthz')).status, 200);
    for (const path of ['/', '/compte.html', '/assistance.html', '/plateforme.html', '/mentions-legales.html']) {
      assert.equal((await fetch(origin + path)).status, 200);
    }
    assert.equal((await fetch(origin + '/server/app.mjs')).status, 404);
    assert.equal((await post('/jobs', {})).status, 401);
    assert.equal((await call('/register', { method:'POST', body:{}, from:'https://example.org' })).status, 403);
    const unverified = await post('/register', { name:'Attente', city:'Paris', email:'attente@example.org', password, trades:['Ménage'] });
    assert.equal((await call('/dashboard', { cookie:unverified.cookie })).status, 403);
    assert.equal((await call('/providers')).data.total, 0);
    const owner = await register('Client', [], 'Paris', {
      kind:'professionnel', businessName:'Société cliente', businessAddress:'Paris', siret:'12345678901235'
    });
    const provider = await register('Artisan', ['Plomberie'], 'Créteil', {
      kind:'professionnel', businessName:'Atelier Test', businessAddress:'Adresse professionnelle test', siret:'12345678901234'
    });
    const billingProfile={legalForm:'EI',vatMode:'exempt',exemption:'TVA non applicable, art. 293 B du CGI',
      discountTerms:'Néant',lateTerms:'Trois fois le taux d’intérêt légal',mandate:true};
    assert.equal((await post('/billing/profile',billingProfile,provider)).status,200);
    assert.equal((await post('/billing/profile',{...billingProfile,mandate:false},owner)).status,200);
    const outsider = await register('Autre', ['Peinture','Plomberie']);
    const search = await call('/providers?category=Plomberie&city=creteil');
    assert.equal(search.data.total, 1);
    assert.equal(search.data.items[0].id, provider.id);
    assert.equal(search.data.items[0].professional_status, 'pending');
    assert.equal(search.data.items[0].email, undefined);
    assert.equal((await call('/providers/' + provider.id)).status, 200);
    assert.equal((await call('/providers?q=fuite')).data.total,2);
    assert.equal((await call('/providers?q=peinture&sort=name')).data.total,1);
    assert.equal((await call('/providers?rating=4.5')).data.total,0);
    assert.equal((await call('/providers?sort=unsafe')).status,400);
    assert.equal((await post('/favorites/'+provider.id,{},owner)).status,200);
    assert.deepEqual((await call('/favorites',{cookie:owner.cookie})).data,[provider.id]);
    assert.deepEqual((await call('/providers?favorites=1',{cookie:owner.cookie})).data.items.map(p=>p.id),[provider.id]);
    assert.equal((await call('/providers?favorites=1',{cookie:outsider.cookie})).data.total,0);
    assert.equal((await call('/providers?favorites=1')).status,401);
    assert.equal((await call('/favorites/'+provider.id,{method:'DELETE',cookie:owner.cookie,from:'https://example.org'})).status,403);
    assert.equal((await call('/favorites/'+provider.id,{method:'DELETE',cookie:owner.cookie})).status,200);
    assert.deepEqual((await call('/favorites',{cookie:owner.cookie})).data,[]);
    assert.equal((await post('/discovery/event',{event:'search'})).status,200);
    assert.equal((await post('/discovery/event',{event:'private'})).status,400);

    const job = { category:'Plomberie', city:'Créteil', title:'Changer un robinet', description:'Remplacer un robinet de cuisine cette semaine.' };
    assert.equal((await post('/jobs',job,outsider)).status,403);
    assert.equal((await call('/workspace',{cookie:outsider.cookie})).data.canPublish,false);
    assert.equal((await call('/workspace',{cookie:owner.cookie})).data.canPublish,true);
    const published = await post('/jobs', job, owner);
    assert.equal(published.status, 201);
    const jobId = published.data.id;
    const offer = await post('/jobs/' + jobId + '/offers', { price:100, message:'Je peux intervenir demain.' }, provider);
    assert.equal(offer.status, 201);
    const offerId = offer.data.id;
    assert.equal((await call('/notifications', { cookie:owner.cookie })).data.unread, 1);
    assert.equal((await post('/offers/' + offerId + '/messages', { body:'Bonjour !' }, owner)).status, 201);
    assert.equal((await call('/offers/' + offerId + '/messages', { cookie:outsider.cookie })).status, 404);
    assert.equal((await post('/jobs/' + jobId + '/select', { offerId }, outsider)).status, 403);
    assert.equal((await post('/jobs/' + jobId + '/select', { offerId }, owner)).status, 409);
    assert.equal((await post('/payment-account', {}, provider)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/select', { offerId }, owner)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/complete', {}, owner)).status, 409);
    assert.equal((await post('/jobs/' + jobId + '/review', {rating:5,comment:'Trop tôt'}, owner)).status, 400);
    assert.equal((await post('/jobs/' + jobId + '/checkout', {}, outsider)).status, 404);
    assert.equal((await post('/jobs/' + jobId + '/checkout', {}, owner)).status, 200);
    assert.equal(checkoutFields.get('payment_intent_data[application_fee_amount]'), '1000');
    assert.equal(checkoutFields.get('line_items[0][price_data][unit_amount]'), '10000');
    const event = JSON.stringify({ id:'evt_test', type:'checkout.session.completed', data:{ object:{
      id:'cs_test123', client_reference_id:checkoutFields.get('client_reference_id'), payment_status:'paid',
      amount_total:10000, currency:'eur', payment_intent:'pi_test123'
    } } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', 'whsec_mock').update(timestamp + '.' + event).digest('hex');
    const webhook = sig => fetch(origin + '/api/payments/webhook', { method:'POST', headers:{ 'stripe-signature':sig }, body:event });
    assert.equal((await webhook('t=' + timestamp + ',v1=' + '0'.repeat(64))).status, 400);
    assert.equal((await webhook('t=' + timestamp + ',v1=' + signature)).status, 200);
    assert.equal((await webhook('t=' + timestamp + ',v1=' + signature)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/complete', {}, owner)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/review', { rating:5 }, outsider)).status, 403);
    assert.equal((await post('/jobs/' + jobId + '/review', { rating:5 }, owner)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/review', { rating:4 }, owner)).status, 409);
    const profile = (await call('/providers/' + provider.id)).data;
    assert.equal(profile.rating, 5);
    assert.equal(profile.reviewItems.length, 1);
    const reviewId = profile.reviewItems[0].public_id;
    assert.equal((await post('/reviews/' + reviewId + '/report', { reason:'Je souhaite vérifier l’authenticité de cet avis.' }, outsider)).status, 404);
    assert.equal((await post('/reviews/' + reviewId + '/report', { reason:'Je souhaite vérifier l’authenticité de cet avis.' }, provider)).status, 201);
    const direct = await post('/jobs', { ...job, recipientId:provider.id }, owner);
    assert.equal(direct.status, 201);
    assert.equal((await call('/jobs/' + direct.data.id, { cookie:outsider.cookie })).status, 404);
    assert.equal((await call('/dashboard', { cookie:provider.cookie })).data.incoming.length, 1);
    assert.equal((await post('/jobs/' + direct.data.id + '/offers', { price:50, message:'Disponible demain.' }, outsider)).status, 404);
    const budgeted=await post('/jobs',{...job,title:'Réparer une canalisation',budgetMinCents:10000,budgetMaxCents:20000,
      shareBudget:false,urgency:'semaine',materials:'prestataire'},owner);
    assert.equal(budgeted.status,201);
    assert.equal((await call('/history')).status,401);
    assert.equal((await call('/history?kind=invalid',{cookie:owner.cookie})).status,400);
    const history=await call('/history?kind=demande',{cookie:owner.cookie});
    assert.ok(history.data.items.some(x=>x.id===budgeted.data.id));
    assert.ok(!(await call('/history?kind=demande',{cookie:outsider.cookie})).data.items.some(x=>x.id===budgeted.data.id));

    const occasional=outsider;
    assert.equal((await post('/jobs',job,occasional)).status,403);
    assert.equal((await post('/jobs/'+budgeted.data.id+'/offers',{message:'Disponible pour deux heures.',
      formulas:[{label:'Horaire',days:1,lines:[{label:'Main-d’œuvre',billingUnit:'prestation',quantityMilli:1000,unitCents:10000}]}]},occasional)).status,201);
    const publicJob=await call('/jobs/'+budgeted.data.id);
    assert.equal(publicJob.data.budget_max_cents,null);
    assert.equal((await call('/jobs/'+budgeted.data.id,{cookie:owner.cookie})).data.budget_max_cents,20000);
    assert.equal((await post('/jobs',{...job,budgetMinCents:30000,budgetMaxCents:10000},owner)).status,400);
    assert.equal((await post('/billing/profile',{...billingProfile,vatMode:'vat',vatNumber:'FRXX123456789'},provider)).status,200);
    const structured=await post('/jobs/'+budgeted.data.id+'/offers',{message:'Intervention et fournitures détaillées.',
      formulas:[{label:'Standard',days:2,discountBps:1000,taxBps:2000,lines:[
        {label:'Main-d’œuvre',billingUnit:'prestation',quantityMilli:1000,unitCents:10000,optional:false},
        {label:'Fournitures',quantityMilli:1000,unitCents:2000,optional:true}]}]},provider);
    assert.equal(structured.status,201);
    assert.equal((await call('/jobs/'+budgeted.data.id+'/quotes',{cookie:outsider.cookie})).status,404);
    const comparison=await call('/jobs/'+budgeted.data.id+'/quotes',{cookie:owner.cookie});
    const option=comparison.data.offers.find(o=>o.id===structured.data.id).formulas[0];
    assert.equal(option.lines.length,2);
    assert.equal(option.lines[0].billingUnit,'prestation');
    assert.equal(option.lines[1].billingUnit,'prestation');
    assert.equal((await post('/jobs/'+budgeted.data.id+'/offers',{message:'Tarif invalide pour test.',
      formulas:[{label:'Standard',days:1,lines:[{label:'Travail',billingUnit:'jour',quantityMilli:1000,unitCents:1000}]}]},provider)).status,400);
    assert.equal((await post('/jobs/'+budgeted.data.id+'/select',{offerId:structured.data.id,optionId:option.id,extras:['forged']},owner)).status,400);
    assert.equal((await post('/jobs/'+budgeted.data.id+'/select',{offerId:structured.data.id,optionId:option.id,extras:[option.lines[1].id],total:1},owner)).status,200);
    const detail=await call('/offers/'+structured.data.id+'/quote',{cookie:provider.cookie});
    assert.equal(detail.data.selected.total,12960);
    assert.equal((await call('/offers/'+structured.data.id+'/quote',{cookie:outsider.cookie})).status,404);
    assert.equal((await post('/jobs/'+budgeted.data.id+'/checkout',{},owner)).status,200);
    assert.equal(checkoutFields.get('line_items[0][price_data][unit_amount]'),'12960');
    assert.equal(checkoutFields.get('payment_intent_data[application_fee_amount]'),'1296');
    assert.equal((await post('/support', { email:'client@example.org', category:'donnees', body:'Je souhaite exercer mon droit d’accès.' })).status, 201);
    assert.equal((await post('/forgot', { email:'Client@example.org' })).status, 200);
    const reset = mail.at(-1).body.match(/#reset=([a-f0-9]{64})/)[1];
    assert.equal((await post('/reset', { token:reset, password:'NouveauMotDePasse123!' })).status, 200);
    assert.equal((await call('/dashboard', { cookie:owner.cookie })).status, 401);
    assert.equal((await post('/reset', { token:reset, password:'NouveauMotDePasse123!' })).status, 400);
    assert.equal((await post('/login', { email:'Client@example.org', password:'NouveauMotDePasse123!' })).status, 200);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('configuration de production obligatoire', async () => {
  await assert.rejects(createApp({ production:true, dbPath:':memory:' }));
  assert.throws(() => createMailer({ production:true, apiKey:'', from:'' }));
});
test('conditions et validation des professionnels', async () => {
  const mail = [];
  const business = { terms:'Conditions de test', professionalTerms:'Professionnels de test', platformRole:'Intermédiation' };
  const server = await createApp({ dbPath:':memory:', business, requireApproval:true, mailer:async m => mail.push(m) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, body, cookie) => {
    const r = await fetch(origin + '/api' + path, { method:'POST', headers:{ Origin:origin, 'Content-Type':'application/json', ...(cookie ? { Cookie:cookie } : {}) }, body:JSON.stringify(body) });
    return { status:r.status, data:await r.json(), cookie:r.headers.get('set-cookie')?.split(';')[0] };
  };
  try {
    const data = { name:'Artisan', city:'Paris', email:'artisan@example.org', password, kind:'professionnel',
      businessName:'Atelier', businessAddress:'Paris', siret:'12345678901234', trades:['Peinture'] };
    assert.equal((await post('/register', data)).status, 400);
    const registration = await post('/register', { ...data, termsAccepted:true });
    assert.equal(registration.status, 201);
    const token = mail.at(-1).body.match(/#verify=([a-f0-9]{64})/)[1];
    assert.equal((await post('/verify', { token, password })).status, 200);
    assert.equal((await (await fetch(origin + '/api/providers')).json()).total, 0);
    assert.equal((await post('/payment-account', {}, registration.cookie)).status, 403);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
