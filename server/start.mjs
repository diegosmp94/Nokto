import { createApp } from './app.mjs';
import { loadBusiness } from './config.mjs';

const production = process.env.NODE_ENV === 'production';
const origin = process.env.PUBLIC_ORIGIN || '';
const server = await createApp({
  business: loadBusiness(), origin, production,
  dbPath: process.env.REQUEST_DB || undefined
});
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log('NOKTO écoute sur http://' + host + ':' + port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
