import { randomUUID } from 'node:crypto';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const stamp=()=>new Date().toISOString();
export function createDisputes({db,notify,payments,billing}) {
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  db.exec(`
    CREATE TABLE IF NOT EXISTS service_disputes (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id), order_id TEXT NOT NULL REFERENCES payment_orders(id),
      opened_by TEXT NOT NULL REFERENCES members(id), reason TEXT NOT NULL, status TEXT NOT NULL,
      refund_amount INTEGER, stripe_refund TEXT UNIQUE, decision TEXT, decided_by TEXT REFERENCES members(id),
      decision_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  function open(memberId,jobId,input) {
    const reason=clean(input.reason,2000);
    if(reason.length<20) throw fail(400,'Décrivez le litige en au moins 20 caractères.');
    const order=one('SELECT * FROM payment_orders WHERE job_id=? AND (owner_id=? OR provider_id=?)',jobId,memberId,memberId);
    if(!order) throw fail(404,'Prestation introuvable.');
    if(order.status!=='paid') throw fail(409,'Le paiement doit être confirmé et sans vérification en cours.');
    if(one('SELECT id FROM service_disputes WHERE job_id=?',jobId)) throw fail(409,'Un litige existe déjà pour cette prestation.');
    const id=randomUUID(),at=stamp();
    run('INSERT INTO service_disputes (id,job_id,order_id,opened_by,reason,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      id,jobId,order.id,memberId,reason,'open',at,at);
    notify(memberId===order.owner_id?order.provider_id:order.owner_id,'Un litige a été ouvert pour cette prestation.');
    return {id,status:'open'};
  }
  function view(memberId,jobId) {
    const order=one('SELECT id FROM payment_orders WHERE job_id=? AND (owner_id=? OR provider_id=?)',jobId,memberId,memberId);
    if(!order) throw fail(404,'Prestation introuvable.');
    return one('SELECT id,status,reason,refund_amount,decision,created_at FROM service_disputes WHERE job_id=?',jobId) || null;
  }
  function list(offset=0) {
    offset=Number.isSafeInteger(offset)?Math.max(0,Math.min(offset,1000000)):0;
    const rows=all(`SELECT d.*,p.amount,j.title FROM service_disputes d JOIN payment_orders p ON p.id=d.order_id
      JOIN jobs j ON j.id=d.job_id ORDER BY d.created_at DESC,d.id LIMIT 51 OFFSET ?`,offset);
    return {items:rows.slice(0,50),next:rows.length>50?offset+50:null};
  }
  function audit(actor,action,id,reason) {
    run('INSERT INTO admin_audit VALUES (?,?,?,?,?,?)',randomUUID(),actor,action,id,reason,stamp());
  }
  function applyRefund(refund) {
    const disputeId=refund?.metadata?.nokto_dispute;
    if(typeof disputeId!=='string') return false;
    const d=one('SELECT * FROM service_disputes WHERE id=?',disputeId);
    const order=d && one('SELECT * FROM payment_orders WHERE id=?',d.order_id);
    if(!d || !order || !/^re_[a-zA-Z0-9]+$/.test(refund.id || '') || refund.payment_intent!==order.payment_intent ||
      refund.amount!==d.refund_amount || (d.stripe_refund && d.stripe_refund!==refund.id)) return false;
    if(d.status==='refunded') return true;
    if(!['refunding','refund_pending'].includes(d.status)) return false;
    let status='refund_pending';
    if(refund.status==='succeeded') status='refunded';
    else if(['failed','canceled'].includes(refund.status)) status='refund_failed';
    run('UPDATE service_disputes SET status=?,stripe_refund=?,updated_at=? WHERE id=?',status,refund.id,stamp(),d.id);
    if(status==='refunded') {
      run('UPDATE payment_orders SET status=? WHERE id=?',d.refund_amount===order.amount?'refunded':'partially_refunded',order.id);
      if (d.refund_amount===order.amount) {
        run("UPDATE jobs SET status='cancelled' WHERE id=? AND status='assigned'",d.job_id);
        run("UPDATE bookings SET status='cancelled' WHERE job_id=? AND status='booked'",d.job_id);
      }
      billing.onRefund(d.job_id,refund.id,d.refund_amount);
      notify(order.owner_id,'Votre remboursement a été confirmé par Stripe.');
      notify(order.provider_id,'Un remboursement a été confirmé pour la prestation.');
    } else if(status==='refund_failed') {
      notify(order.owner_id,'Le remboursement nécessite une vérification par Mon intervenant.');
    }
    return true;
  }
  async function decide(actor,id,input) {
    const reason=clean(input.reason,500), decision=input.decision;
    if(reason.length<5 || !['reject','refund','refresh'].includes(decision)) throw fail(400,'Décision ou motif invalide.');
    let d=one('SELECT * FROM service_disputes WHERE id=?',id);
    if(!d) throw fail(404,'Litige introuvable.');
    let order=one('SELECT * FROM payment_orders WHERE id=?',d.order_id);
    if(decision==='reject') {
      db.exec('BEGIN IMMEDIATE');
      try {
        const changed=run("UPDATE service_disputes SET status='rejected',decision=?,decided_by=?,decision_at=?,updated_at=? WHERE id=? AND status='open'",
          reason,actor,stamp(),stamp(),id);
        if(!changed.changes) throw fail(409,'Ce litige est déjà en cours de traitement.');
        audit(actor,'reject-dispute',id,reason);
        notify(order.owner_id,'Une décision a été enregistrée pour votre litige.');
        notify(order.provider_id,'Une décision a été enregistrée pour ce litige.');
        db.exec('COMMIT');return {status:'rejected'};
      } catch(e) {db.exec('ROLLBACK');throw e;}
    }
    if(!payments.enabled) throw fail(503,'Stripe doit être configuré pour rembourser.');
    if(decision==='refresh') {
      if(d.status==='refund_pending' && d.stripe_refund) {
        const refund=await payments.getRefund(d.stripe_refund);
        db.exec('BEGIN IMMEDIATE');
        try {applyRefund(refund);db.exec('COMMIT');} catch(e){db.exec('ROLLBACK');throw e;}
        return {status:one('SELECT status FROM service_disputes WHERE id=?',id).status};
      }
      if(d.status!=='refunding') throw fail(409,'Aucun remboursement à actualiser.');
    } else {
      const amount=input.amount;
      if(!Number.isSafeInteger(amount) || amount<1 || amount>order.amount) throw fail(400,'Montant de remboursement invalide.');
      db.exec('BEGIN IMMEDIATE');
      try {
        if(order.status!=='paid' || !order.payment_intent) throw fail(409,'Paiement à vérifier dans Stripe.');
        const changed=run("UPDATE service_disputes SET status='refunding',refund_amount=?,decision=?,decided_by=?,decision_at=?,updated_at=? WHERE id=? AND status='open'",
          amount,reason,actor,stamp(),stamp(),id);
        if(!changed.changes) throw fail(409,'Ce litige est déjà en cours de traitement.');
        run("UPDATE payment_orders SET status='review' WHERE id=? AND status='paid'",order.id);
        audit(actor,'refund-dispute',id,reason+' · '+amount+' centimes');
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      d=one('SELECT * FROM service_disputes WHERE id=?',id);
    }
    if(Date.now()-Date.parse(d.decision_at)>20*3600000) throw fail(409,'Vérifiez ce remboursement directement dans Stripe avant toute nouvelle tentative.');
    const refund=await payments.refund(order,d.refund_amount,d.id);
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!applyRefund(refund)) throw fail(409,'Réponse de remboursement à rapprocher dans Stripe.');
      db.exec('COMMIT');
    } catch(e){db.exec('ROLLBACK');throw e;}
    return {status:one('SELECT status FROM service_disputes WHERE id=?',id).status};
  }
  return {open,view,list,decide,applyRefund};
}
