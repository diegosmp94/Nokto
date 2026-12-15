import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server/app.mjs';

const password = 'MotDePasseDeTest123!';
test('parcours complet, confidentialité et autorisations', async () => {
  const server = await createApp({ dbPath: ':memory:' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(path, { method = 'GET', body, cookie, from = origin } = {}) {
    const headers = {};
    if (method !== 'GET') { headers.Origin = from; headers['Content-Type'] = 'application/json'; }
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(origin + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0] };
  }
  async function register(name, trades = [], city = 'Paris') {
    const r = await call('/register', { method:'POST', body:{ name, city, email:name + '@example.org', password, trades } });
    assert.equal(r.status, 201);
    return { id:r.data.member.id, cookie:r.cookie };
  }
  const post = (path, body, who) => call(path, { method:'POST', body, cookie:who?.cookie });
  try {
    assert.equal((await fetch(origin)).status, 200);
    assert.equal((await fetch(origin + '/mentions-legales.html')).status, 200);
    assert.equal((await fetch(origin + '/server/app.mjs')).status, 404);
    assert.equal((await call('/jobs', { method:'POST', body:{} })).status, 401);
    assert.equal((await call('/register', { method:'POST', body:{}, from:'https://example.org' })).status, 403);
    const owner = await register('Client');
    const provider = await register('Artisan', ['Plomberie']);
    const outsider = await register('Autre', ['Peinture']);
    const providers = await call('/providers');
    assert.equal(providers.data.total, 2);
    assert.equal(providers.data.items[0].email, undefined);
    const plumbing = await call('/providers?category=' + encodeURIComponent('Plomberie') + '&city=paris');
    assert.equal(plumbing.data.total, 1);
    assert.equal(plumbing.data.items[0].id, provider.id);
    assert.equal((await call('/providers?category=Plomberie&city=Lyon')).data.total, 0);
    assert.equal((await call('/providers?category=inconnu')).status, 400);
    const profile = await call('/providers/' + provider.id);
    assert.equal(profile.data.name, 'Artisan');
    assert.equal(profile.data.email, undefined);
    const local = await register('Local', ['Plomberie'], 'Créteil');
    const accent = await call('/providers?category=Plomberie&city=creteil');
    assert.equal(accent.data.total, 1);
    assert.equal(accent.data.items[0].id, local.id);
    const job = { category:'Plomberie', city:'Paris', title:'Changer un robinet', description:'Remplacer un robinet de cuisine cette semaine.' };
    const published = await post('/jobs', job, owner);
    assert.equal(published.status, 201);
    const jobId = published.data.id;
    assert.equal((await call('/jobs')).data.length, 1);
    assert.equal((await post('/jobs/' + jobId + '/offers', { price:100, message:'Je peux intervenir demain.' }, owner)).status, 400);
    const offer = await post('/jobs/' + jobId + '/offers', { price:100, message:'Je peux intervenir demain.' }, provider);
    assert.equal(offer.status, 201);
    assert.equal((await post('/jobs/' + jobId + '/offers', { price:100, message:'Une deuxième proposition.' }, provider)).status, 409);
    const offerId = offer.data.id;
    assert.equal((await post('/offers/' + offerId + '/messages', { body:'Bonjour !' }, owner)).status, 201);
    assert.equal((await call('/offers/' + offerId + '/messages', { cookie:outsider.cookie })).status, 404);
    assert.equal((await call('/offers/' + offerId + '/messages', { cookie:provider.cookie })).data.messages.length, 1);
    assert.equal((await post('/jobs/' + jobId + '/select', { offerId }, outsider)).status, 403);
    assert.equal((await post('/jobs/' + jobId + '/select', { offerId }, owner)).status, 200);
    assert.equal((await call('/jobs')).data.length, 0);
    assert.equal((await post('/jobs/' + jobId + '/complete', {}, owner)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/review', { rating:5, comment:'Très bien' }, owner)).status, 200);
    assert.equal((await post('/jobs/' + jobId + '/review', { rating:4 }, owner)).status, 409);
    assert.equal((await call('/providers/' + provider.id)).data.rating, 5);
    const direct = await post('/jobs', { ...job, recipientId:provider.id }, owner);
    assert.equal(direct.status, 201);
    const privateId = direct.data.id;
    assert.equal((await call('/jobs')).data.length, 0);
    assert.equal((await call('/jobs/' + privateId, { cookie:outsider.cookie })).status, 404);
    assert.equal((await call('/jobs/' + privateId, { cookie:provider.cookie })).status, 200);
    assert.equal((await call('/dashboard', { cookie:provider.cookie })).data.incoming.length, 1);
    assert.equal((await post('/jobs/' + privateId + '/offers', { price:50, message:'Disponible demain.' }, outsider)).status, 404);
    assert.equal((await post('/jobs/' + privateId + '/offers', { price:50, message:'Disponible demain.' }, provider)).status, 201);
    assert.equal((await post('/logout', {}, owner)).status, 200);
    assert.equal((await call('/dashboard', { cookie:owner.cookie })).status, 401);
    const login = await call('/login', { method:'POST', body:{ email:'Client@example.org', password } });
    assert.equal(login.status, 200);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('configuration de production obligatoire', async () => {
  await assert.rejects(createApp({ production:true, dbPath:':memory:' }));
});
