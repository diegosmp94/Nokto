export function marketInsights({db,billing,delivery},days=30) {
  days=[7,30,90].includes(days)?days:30;
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const since=new Date(Date.now()-days*86400000).toISOString();
  const jobs=one(`SELECT count(*) AS total,
    sum(CASE WHEN status IN ('assigned','completed') THEN 1 ELSE 0 END) AS assigned,
    sum(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,
    sum(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled
    FROM jobs WHERE created_at>=?`,since);
  const quotes=one(`SELECT count(*) AS total,count(DISTINCT j.id) AS covered FROM offers o
    JOIN jobs j ON j.id=o.job_id WHERE j.created_at>=?`,since);
  const finance=one(`SELECT count(*) AS payments,coalesce(sum(p.amount),0) AS gross,
    coalesce(sum(p.fee),0) AS fees,coalesce(sum(CASE WHEN d.status='refunded' THEN d.refund_amount ELSE 0 END),0) AS refunds,
    coalesce(sum(CASE WHEN d.status='refunded' THEN round(p.fee*1.0*d.refund_amount/p.amount) ELSE 0 END),0) AS feeRefunds
    FROM payment_orders p LEFT JOIN service_disputes d ON d.order_id=p.id
    WHERE p.paid_at>=? AND p.status IN ('paid','partially_refunded','refunded')`,since);
  const categories=all(`SELECT j.category,count(*) AS jobs,
    sum(CASE WHEN j.status IN ('assigned','completed') THEN 1 ELSE 0 END) AS assigned,
    sum(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed
    FROM jobs j WHERE j.created_at>=? GROUP BY j.category ORDER BY jobs DESC,j.category LIMIT 20`,since);
  const operations=one(`SELECT
    (SELECT count(*) FROM service_disputes WHERE status IN ('open','refunding','refund_pending','refund_failed')) AS disputes,
    (SELECT count(*) FROM bookings WHERE status='booked' AND starts>=?) AS upcomingBookings,
    (SELECT count(*) FROM payment_orders WHERE status='review') AS paymentsToReview`,Date.now());
  return {days,jobs:{...jobs,assigned:jobs.assigned || 0,completed:jobs.completed || 0,cancelled:jobs.cancelled || 0},
    quotes,finance, categories,operations:{...operations,legacyBilling:billing.pendingCount()},delivery:delivery.stats(),
    failures:delivery.failures()};
}
