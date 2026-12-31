import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

const error = (status, message) => Object.assign(new Error(message), { status });
export function verifyStripeSignature(raw, header, secret, timestamp = Date.now()) {
  if (!secret || typeof header !== 'string') return false;
  const parts = header.split(',').map(p => p.split('='));
  const time = parts.find(([key]) => key === 't')?.[1];
  if (!/^\d+$/.test(time || '') || Math.abs(timestamp / 1000 - Number(time)) > 300) return false;
  const expected = createHmac('sha256', secret).update(time + '.').update(raw).digest();
  return parts.filter(([key, value]) => key === 'v1' && /^[a-f0-9]{64}$/.test(value || ''))
    .some(([, value]) => timingSafeEqual(expected, Buffer.from(value, 'hex')));
}
async function rawBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1048576) throw error(413, 'Notification trop volumineuse.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export function createPayments({ db, origin, notify, onPayment=()=>{}, onRefundEvent=()=>false, secretKey = process.env.STRIPE_SECRET_KEY,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET, fetcher = fetch } = {}) {
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_accounts (
      member_id TEXT PRIMARY KEY REFERENCES members(id), stripe_account TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
      owner_id TEXT NOT NULL REFERENCES members(id), provider_id TEXT NOT NULL REFERENCES members(id),
      stripe_account TEXT NOT NULL, amount INTEGER NOT NULL, fee INTEGER NOT NULL,
      status TEXT NOT NULL, session_id TEXT, payment_intent TEXT, generation INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS payment_events (id TEXT PRIMARY KEY, received_at TEXT NOT NULL);
  `);
  if (!db.prepare('PRAGMA table_info(payment_orders)').all().some(c=>c.name==='paid_at'))
    db.exec('ALTER TABLE payment_orders ADD COLUMN paid_at TEXT');
  const enabled = Boolean(secretKey && webhookSecret && origin);
  async function stripe(path, fields, idempotency) {
    if (!enabled) throw error(503, 'Le paiement est temporairement indisponible.');
    const headers = { Authorization:'Bearer ' + secretKey, 'Stripe-Version':'2024-06-20' };
    if (fields) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    if (idempotency) headers['Idempotency-Key'] = idempotency;
    let response;
    try {
      response = await fetcher('https://api.stripe.com/v1/' + path, {
        method:fields ? 'POST' : 'GET', headers, body:fields ? new URLSearchParams(fields).toString() : undefined,
        signal:AbortSignal.timeout(15000)
      });
    } catch { throw error(503, 'Le prestataire de paiement est indisponible.'); }
    if (!response.ok) throw error(503, 'Le prestataire de paiement n’a pas pu traiter la demande.');
    return response.json();
  }
  function stripeUrl(value) {
    let url;
    try { url = new URL(value); } catch { throw error(503, 'Lien de paiement indisponible.'); }
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.stripe.com')) throw error(503, 'Lien de paiement indisponible.');
    return url.href;
  }
  async function accountStatus(memberId) {
    const row = one('SELECT stripe_account FROM payment_accounts WHERE member_id=?', memberId);
    if (!row || !enabled) return { connected:Boolean(row), ready:false, enabled };
    const account = await stripe('accounts/' + encodeURIComponent(row.stripe_account));
    return { connected:true, ready:Boolean(account.payouts_enabled && account.capabilities?.transfers === 'active'), enabled };
  }
  async function onboarding(member, base) {
    if (!enabled) throw error(503, 'Le paiement est temporairement indisponible.');
    if (!JSON.parse(member.trades).length) throw error(400, 'Ajoutez au moins un métier à votre profil.');
    let row = one('SELECT stripe_account FROM payment_accounts WHERE member_id=?', member.id);
    if (!row) {
      const account = await stripe('accounts', {
        type:'express', country:'FR', email:member.email,
        'capabilities[transfers][requested]':'true', 'capabilities[card_payments][requested]':'true'
      }, 'nokto-account-' + member.id);
      if (!/^acct_[a-zA-Z0-9]+$/.test(account.id)) throw error(503, 'Compte de paiement invalide.');
      run('INSERT OR IGNORE INTO payment_accounts VALUES (?,?)', member.id, account.id);
      row = one('SELECT stripe_account FROM payment_accounts WHERE member_id=?', member.id);
    }
    const link = await stripe('account_links', { account:row.stripe_account, type:'account_onboarding',
      refresh_url:base + '/?paiement=profil#espace', return_url:base + '/?paiement=profil#espace' });
    return { url:stripeUrl(link.url) };
  }
  async function checkout(member, job) {
    if (!enabled) throw error(503, 'Le paiement est temporairement indisponible.');
    if (job.owner_id !== member.id || job.status !== 'assigned' || !job.selected_offer) throw error(404, 'Paiement indisponible.');
    const offer = one('SELECT * FROM offers WHERE id=? AND job_id=?', job.selected_offer, job.id);
    if (!offer || !Number.isSafeInteger(offer.price_cents) || offer.price_cents < 50) throw error(400, 'Le montant du devis est invalide.');
    const account = one('SELECT stripe_account FROM payment_accounts WHERE member_id=?', offer.member_id);
    if (!account) throw error(409, 'Le prestataire doit d’abord activer son compte de paiement.');
    const remote = await stripe('accounts/' + encodeURIComponent(account.stripe_account));
    if (!remote.payouts_enabled || remote.capabilities?.transfers !== 'active') throw error(409, 'Le compte de paiement du prestataire doit être complété.');
    if (one('SELECT status FROM jobs WHERE id=?', job.id)?.status !== 'assigned') throw error(409, 'Cette demande n’est plus attribuée.');
    const amount = job.selected_price_cents ?? offer.price_cents;
    if (!Number.isSafeInteger(amount) || amount<50 || amount>99999999) throw error(400,'Montant sélectionné invalide.');
    const fee = Math.round(amount * 0.20);
    run('INSERT OR IGNORE INTO payment_orders (id,job_id,owner_id,provider_id,stripe_account,amount,fee,status) VALUES (?,?,?,?,?,?,?,?)',
      randomUUID(), job.id, member.id, offer.member_id, account.stripe_account, amount, fee, 'pending');
    let order = one('SELECT * FROM payment_orders WHERE job_id=?', job.id);
    if (order.status === 'paid') throw error(409, 'Ce devis est déjà payé.');
    if (order.status !== 'pending') throw error(409, 'Ce paiement nécessite une vérification par Mon intervenant.');
    if (order.session_id) {
      const existing = await stripe('checkout/sessions/' + encodeURIComponent(order.session_id));
      if (existing.status === 'open' && existing.url) return { url:stripeUrl(existing.url) };
      if (existing.status !== 'expired') throw error(409, 'Le paiement est en cours de confirmation.');
      run('UPDATE payment_orders SET session_id=NULL,generation=generation+1 WHERE id=? AND session_id=?', order.id, order.session_id);
      order = one('SELECT * FROM payment_orders WHERE id=?', order.id);
    }
    const session = await stripe('checkout/sessions', {
      mode:'payment', client_reference_id:order.id,
      'line_items[0][price_data][currency]':'eur', 'line_items[0][price_data][unit_amount]':String(order.amount),
      'line_items[0][price_data][product_data][name]':'Mon intervenant · ' + job.title,
      'line_items[0][quantity]':'1', 'payment_intent_data[application_fee_amount]':String(order.fee),
      'payment_intent_data[transfer_data][destination]':order.stripe_account,
      'payment_intent_data[metadata][nokto_order]':order.id,
      success_url:origin + '/?paiement=retour#espace', cancel_url:origin + '/?paiement=annule#espace'
    }, 'nokto-checkout-' + order.id + '-' + order.generation);
    run('UPDATE payment_orders SET session_id=? WHERE id=? AND status=\'pending\'', session.id, order.id);
    return { url:stripeUrl(session.url) };
  }
  async function cancel(job) {
    const order = one('SELECT * FROM payment_orders WHERE job_id=?', job.id);
    if (!order) return;
    if (order.status !== 'pending' || !order.session_id) throw error(409, 'Le paiement doit être vérifié avant l’annulation.');
    const session = await stripe('checkout/sessions/' + encodeURIComponent(order.session_id));
    if (session.status === 'complete') throw error(409, 'Le paiement est déjà en cours de confirmation.');
    if (session.status === 'open') await stripe('checkout/sessions/' + encodeURIComponent(order.session_id) + '/expire', {});
    const result = run("UPDATE payment_orders SET status='cancelled' WHERE id=? AND status='pending'", order.id);
    if (!result.changes) throw error(409, 'Le paiement a changé de statut.');
  }
  async function refund(order,amount,disputeId) {
    if (!order.payment_intent || !/^pi_[a-zA-Z0-9]+$/.test(order.payment_intent) ||
      !Number.isSafeInteger(amount) || amount<1 || amount>order.amount) throw error(400,'Remboursement invalide.');
    return stripe('refunds',{payment_intent:order.payment_intent,amount:String(amount),reverse_transfer:'true',
      refund_application_fee:'true','metadata[nokto_dispute]':disputeId},'nokto-refund-'+disputeId);
  }
  async function getRefund(refundId) {
    if (!/^re_[a-zA-Z0-9]+$/.test(refundId || '')) throw error(400,'Référence invalide.');
    return stripe('refunds/'+encodeURIComponent(refundId));
  }
  async function webhook(req) {
    if (!enabled) throw error(503, 'Paiement non configuré.');
    const raw = await rawBody(req);
    if (!verifyStripeSignature(raw, req.headers['stripe-signature'], webhookSecret)) throw error(400, 'Signature invalide.');
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { throw error(400, 'Notification invalide.'); }
    if (!event.id || event.account) throw error(400, 'Notification invalide.');
    if (one('SELECT id FROM payment_events WHERE id=?', event.id)) return { ok:true };
    const object = event.data?.object;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type) && object?.payment_status === 'paid') {
        const order = one('SELECT * FROM payment_orders WHERE id=?', object.client_reference_id || '');
        if (!order || order.session_id !== object.id || order.amount !== object.amount_total || object.currency !== 'eur' || typeof object.payment_intent !== 'string') {
          throw error(409, 'Paiement à rapprocher.');
        }
        if (order.status === 'pending') {
          run("UPDATE payment_orders SET status='paid',payment_intent=?,paid_at=? WHERE id=?", object.payment_intent, new Date().toISOString(), order.id);
          onPayment(order.job_id);
          notify(order.owner_id, 'Votre paiement sur Mon intervenant est confirmé.');
          notify(order.provider_id, 'Le devis choisi a été payé.');
        }
      } else if (event.type==='checkout.session.async_payment_failed' && object?.id) {
        const order=one("SELECT * FROM payment_orders WHERE session_id=? AND status='pending'",object.id);
        if (order) {
          run('UPDATE payment_orders SET session_id=NULL,generation=generation+1 WHERE id=?',order.id);
          notify(order.owner_id,'Le paiement n’a pas abouti. Vous pouvez réessayer depuis Mon intervenant.');
        }
      } else if (['refund.created','refund.updated','refund.failed'].includes(event.type)) {
        onRefundEvent(object);
      } else if (['charge.refunded','charge.dispute.created'].includes(event.type) && typeof object?.payment_intent === 'string') {
        const order = one('SELECT * FROM payment_orders WHERE payment_intent=?', object.payment_intent);
        const expected = event.type==='charge.refunded' && one("SELECT id FROM service_disputes WHERE order_id=? AND status IN ('refunding','refund_pending','refunded') AND refund_amount=?",order?.id || '',object.amount_refunded || 0);
        if (order && !expected) {
          run("UPDATE payment_orders SET status='review' WHERE id=?", order.id);
          const member = one('SELECT email FROM members WHERE id=?', order.owner_id);
          run('INSERT INTO support_tickets VALUES (?,?,?,?,?,?,?)', randomUUID(), member.email, 'signalement',
            order.id, 'Paiement à examiner dans Stripe : ' + event.type, 'open', new Date().toISOString());
          notify(order.owner_id, 'Ce paiement nécessite une vérification par Mon intervenant.');
        }
      }
      run('INSERT INTO payment_events VALUES (?,?)', event.id, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok:true };
  }
  return { enabled, accountStatus, onboarding, checkout, cancel, webhook, refund, getRefund };
}
