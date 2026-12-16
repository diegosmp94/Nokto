import { calculateQuote } from '../public/quote-core.js';

export function offerFormulas(offer) {
  if (offer.quote_data) return JSON.parse(offer.quote_data);
  return [{id:'legacy',label:'Devis forfaitaire',note:'',days:null,discountBps:0,taxBps:0,
    lines:[{id:'base',label:'Prestation',billingUnit:'prestation',quantityMilli:1000,unitCents:offer.price_cents,optional:false}]}];
}
export function selectQuote(offer,optionId,extras=[]) {
  const formulas=offerFormulas(offer);
  const option=offer.quote_data ? formulas.find(x=>x.id===optionId) : formulas[0];
  if (!option || (!offer.quote_data && optionId && optionId!=='legacy')) throw new Error('Choisissez une formule disponible.');
  const result=calculateQuote(option,extras);
  return {optionId:option.id,extras:[...extras],...result};
}
