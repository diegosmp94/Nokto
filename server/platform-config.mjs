import { existsSync,readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { platformBillingProfile } from './billing.mjs';

export function loadPlatformBilling(business,path=resolve('config/platform-billing.json')) {
  if (!existsSync(path)) return null;
  return platformBillingProfile(business,JSON.parse(readFileSync(path,'utf8')));
}
