// Shared integer arithmetic for quote previews and server validation.
export const MAX_CENTS = 99999999;
const fail = message => { throw new Error(message); };
const label = (v,max) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const integer = (v,min,max,name) => {
  if (!Number.isSafeInteger(v) || v<min || v>max) fail('Valeur invalide : ' + name + '.');
  return v;
};
export function parseDecimal(value, digits=2) {
  const s=String(value ?? '').trim().replace(',','.');
  if (digits===0) return /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
  if (!new RegExp('^\\d+(?:\\.\\d{1,'+digits+'})?$').test(s)) return null;
  const [whole,fraction='']=s.split('.');
  const n=Number(whole)*10**digits + Number(fraction.padEnd(digits,'0'));
  return Number.isSafeInteger(n) ? n : null;
}
export function normalizeQuote(input,makeId) {
  if (!Array.isArray(input) || !input.length || input.length>5) fail('Indiquez de 1 à 5 formules.');
  return input.map(o => {
    if (!o || typeof o !== 'object') fail('Formule invalide.');
    const name=label(o.label,80), note=label(o.note,500);
    if (name.length<2) fail('Nommez chaque formule.');
    const days=integer(o.days,1,365,'délai en jours');
    const discountBps=integer(o.discountBps ?? 0,0,10000,'remise');
    const taxBps=integer(o.taxBps ?? 0,0,10000,'TVA');
    if (!Array.isArray(o.lines) || !o.lines.length || o.lines.length>20) fail('Indiquez de 1 à 20 lignes par formule.');
    const lines=o.lines.map(l => {
      if (!l || typeof l !== 'object') fail('Ligne invalide.');
      const description=label(l.label,100);
      if (description.length<2) fail('Nommez chaque ligne.');
      const billingUnit=l.billingUnit ?? 'prestation';
      if (billingUnit !== 'prestation') fail('Seule la tarification à la prestation est autorisée.');
      const quantityMilli=integer(l.quantityMilli,1000,1000000,'quantité');
      if(quantityMilli%1000!==0) fail('Indiquez un nombre entier de prestations.');
      return {id:makeId(),label:description,billingUnit,quantityMilli,
        unitCents:integer(l.unitCents,0,MAX_CENTS,'prix unitaire'),optional:l.optional===true};
    });
    if (lines.filter(l=>l.optional).length>8 || !lines.some(l=>!l.optional)) fail('Prévoyez une ligne incluse et au plus 8 options.');
    const result={id:makeId(),label:name,note,days,discountBps,taxBps,lines};
    calculateQuote(result,[]);
    calculateQuote(result,lines.filter(l=>l.optional).map(l=>l.id));
    return result;
  });
}
export function calculateQuote(option,extras=[]) {
  if (!Array.isArray(extras) || extras.length>8 || new Set(extras).size!==extras.length) fail('Options invalides.');
  const allowed=new Set(option.lines.filter(l=>l.optional).map(l=>l.id));
  if (extras.some(id=>!allowed.has(id))) fail('Option introuvable.');
  const lines=option.lines.filter(l=>!l.optional || extras.includes(l.id)).map(l=>({
    ...l, total:Math.round(l.quantityMilli*l.unitCents/1000)
  }));
  const subtotal=lines.reduce((sum,l)=>sum+l.total,0);
  if (!Number.isSafeInteger(subtotal) || subtotal>MAX_CENTS) fail('Le sous-total dépasse 999 999,99 €.');
  const discount=Math.round(subtotal*option.discountBps/10000);
  const tax=Math.round((subtotal-discount)*option.taxBps/10000);
  const total=subtotal-discount+tax;
  if (!Number.isSafeInteger(total) || total<50 || total>MAX_CENTS) fail('Le total doit être compris entre 0,50 € et 999 999,99 €.');
  return {lines,subtotal,discount,tax,total,fee:Math.round(total*0.1)};
}
