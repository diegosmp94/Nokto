import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const legalFields = ['editor', 'director', 'contact', 'host', 'privacyContact', 'purposes', 'recipients', 'retention', 'rights', 'authority'];
export function loadBusiness(path = resolve('config/business.json')) {
  if (!existsSync(path)) return null;
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!legalFields.every((key) => typeof raw[key] === 'string' && raw[key].trim().length > 0)) return null;
  return Object.fromEntries(legalFields.map((key) => [key, raw[key].trim()]));
}
