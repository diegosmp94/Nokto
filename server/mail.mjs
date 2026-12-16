import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

export function createMailer({ production = false, apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, outbox = resolve('data/outbox') } = {}) {
  if (production && (!apiKey || !from)) throw new Error('Production requires RESEND_API_KEY and MAIL_FROM.');
  return async function sendMail({ to, subject, body, idempotencyKey }) {
    if (apiKey && from) {
      const response = await fetch('https://api.resend.com/emails', {
        method:'POST',
        headers:{ Authorization:'Bearer ' + apiKey, 'Content-Type':'application/json', ...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{}) },
        body:JSON.stringify({ from, to:[to], subject, text:body }),
        signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error('Email delivery failed');
      return;
    }
    await mkdir(outbox, { recursive:true, mode:0o700 });
    await writeFile(resolve(outbox, randomUUID() + '.json'), JSON.stringify({ to, subject, body }), { mode:0o600, flag:'wx' });
  };
}
