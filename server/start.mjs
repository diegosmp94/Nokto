import { createApp } from './app.mjs';
import { loadBusiness } from './config.mjs';
import { createMailer } from './mail.mjs';
import { loadPlatformBilling } from './platform-config.mjs';

const production = process.env.NODE_ENV === 'production';
const origin = process.env.PUBLIC_ORIGIN || '';
if (production && (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET)) {
  throw new Error('Production requires STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.');
}
if (production && !/^sk_live_/.test(process.env.STRIPE_SECRET_KEY) && process.env.STRIPE_TEST_MODE !== 'true') {
  throw new Error('Use a live Stripe key for production or explicitly set STRIPE_TEST_MODE=true for staging.');
}
const business=loadBusiness();
const server = await createApp({
  business,platformBilling:loadPlatformBilling(business), origin, production, mailer:createMailer({ production }),
  allowIndividuals:true, requireApproval:production, dbPath:process.env.REQUEST_DB || undefined
});
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log('Mon intervenant écoute sur http://' + host + ':' + port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
