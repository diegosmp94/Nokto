import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { cityPoint, distanceKm, indexCities, matchesSearch } from '../public/discovery-core.js';

const source=readFileSync(new URL('../supabase/functions/mon-intervenant-api/index.ts',import.meta.url),'utf8').replace(/^import .*;/,'');
const jobId='10000000-0000-4000-8000-000000000001';
const offerId='10000000-0000-4000-8000-000000000002';
const option={id:'option',discountBps:1000,taxBps:2000,lines:[
  {id:'base',optional:false,quantityMilli:1000,unitCents:10000},
  {id:'extra',optional:true,quantityMilli:1000,unitCents:2500}
]};
const choice={offerId,optionId:'option',extras:['extra'],total:13500};
function setup() {
  const job={id:jobId,status:'open',owner_id:'client',recipient_id:'pro'};
  const offer={id:offerId,job_id:jobId,member_id:'pro',quote_data:JSON.stringify([option])};
  const db={from(table){
    const row=table==='jobs'?job:offer;
    const tests=[];
    let values;
    return {
      select(){return this;},
      update(patch){values=patch;return this;},
      eq(key,value){tests.push(()=>row[key]===value);return this;},
      maybeSingle(){
        if(!tests.every(fn=>fn()))return {data:null};
        if(values)Object.assign(row,values);
        return {data:row};
      }
    };
  }};
  const context={createClient:()=>db,TextDecoder,Deno:{serve(){},env:{get:()=> 'test'}}};
  runInNewContext(source,context);
  const act=(body,actor='client',action='select')=>context.jobAction(
    new Request('https://example.org',{method:'POST',body:JSON.stringify(body)}),
    '/api/jobs/'+jobId+'/'+action,{row:{id:actor}});
  return {act,job,offer,context};
}
test('Acceptation avec option, remise et TVA, puis clôture unique',async()=>{
  const {job,act}=setup();
  await act(choice);
  assert.equal(job.selected_price_cents,13500);
  assert.equal(job.selected_extras,'["extra"]');
  assert.equal(job.status,'assigned');
  await assert.rejects(act(choice),{status:409});
  await assert.rejects(act({},'pro','complete'),{status:403});
  await act({},'client','complete');
  assert.equal(job.status,'completed');
  await assert.rejects(act({},'client','complete'),{status:409});
});
test('Le montant et les lignes du devis sont contrôlés côté serveur',async()=>{
  const {act,job,offer}=setup();
  await assert.rejects(act({...choice,total:1}),{status:409});
  await assert.rejects(act({...choice,extras:['extra','extra']}),{status:400});
  await assert.rejects(act({...choice,extras:['absent']}),{status:400});
  await assert.rejects(act({...choice,optionId:'absent'}),{status:400});
  await assert.rejects(act(choice,'pro'),{status:403});
  offer.job_id='autre';
  await assert.rejects(act(choice),{status:404});
  assert.equal(job.status,'open');
});
test('Seuls les deux participants peuvent consulter les échanges du devis',async()=>{
  const {context}=setup();
  for(const id of ['client','pro','tiers']) {
    assert.equal(Boolean(await context.offerAccess(offerId,{row:{id}})),id!=='tiers');
  }
});
test('Recherche autour de Paris, mots-clés et communes homonymes',()=>{
  indexCities(JSON.parse(readFileSync(new URL('../public/communes.json',import.meta.url))));
  assert.ok(distanceKm(cityPoint('Paris'),cityPoint('Créteil'))<25);
  assert.ok(distanceKm(cityPoint('Paris'),cityPoint('Lyon'))>300);
  assert.ok(cityPoint('Brest'));
  assert.equal(cityPoint('Saint-Denis'),null);
  assert.ok(cityPoint('Saint-Denis (93)'));
  assert.ok(matchesSearch('Plomberie','fuite'));
});
