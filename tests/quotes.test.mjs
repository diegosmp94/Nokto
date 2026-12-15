import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuote, calculateQuote, parseDecimal } from '../public/quote-core.js';
import { selectQuote } from '../server/quote-service.mjs';

test('calcul des formules, options, remise et taxe en centimes',()=>{
  let id=0;
  const [option]=normalizeQuote([{label:'Standard',days:2,discountBps:1000,taxBps:2000,lines:[
    {label:'Intervention',quantityMilli:1000,unitCents:10000},
    {label:'Fournitures',quantityMilli:1000,unitCents:2000,optional:true}
  ]}],()=>String(++id));
  assert.equal(calculateQuote(option).total,10800);
  const selected=selectQuote({quote_data:JSON.stringify([option])},option.id,[option.lines[1].id]);
  assert.equal(selected.total,12960);assert.equal(selected.fee,1296);
  assert.throws(()=>calculateQuote(option,['unknown']));
  assert.throws(()=>calculateQuote(option,[option.lines[1].id,option.lines[1].id]));
  assert.throws(()=>selectQuote({quote_data:JSON.stringify([option])},'wrong',[]));
  assert.equal(selectQuote({price_cents:5000},'legacy',[]).total,5000);
  assert.equal(parseDecimal('12,50'),1250);assert.equal(parseDecimal('2',0),2);
  assert.equal(parseDecimal('1e3'),null);assert.equal(parseDecimal('-1'),null);
});
