import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const legalFields = [
  'legalName', 'legalForm', 'registeredOffice', 'siren', 'director', 'contact', 'host',
  'privacyContact', 'purposes', 'recipients', 'retention', 'rights', 'authority',
  'platformRole', 'ranking', 'moderation', 'complaints', 'terms', 'professionalTerms', 'transfers'
];
export function loadBusiness(path = resolve('config/business.json')) {
  if (!existsSync(path)) return null;
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!legalFields.every(key => typeof raw[key] === 'string' && raw[key].trim().length > 0)) return null;
  const data = Object.fromEntries(legalFields.map(key => [key, raw[key].trim()]));
  if (!/^\d{9}$/.test(data.siren) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contact)) return null;
  return { ...data, editor:[data.legalName, data.legalForm, data.registeredOffice, 'SIREN ' + data.siren].join(' · ') };
}
