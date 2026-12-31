import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../supabase/functions/mon-intervenant-api/index.ts', import.meta.url),'utf8').replace(/^import .*;/,'');
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function setup(admin, suspended=false) {
  let serve;
  const calls = [];
  const db = {
    auth:{ getUser:async()=>({data:{user:{id}}}) },
    from(name) {
      return {
        select(){return this;}, eq(){return this;},
        maybeSingle(){
          if(name==='members') return {data:{id,verified_at:'ok',suspended_at:suspended}};
          if(name==='admin_members') return {data:admin?{member_id:id}:null};
          throw Error(name);
        }
      };
    },
    rpc(name,args){calls.push([name,args]);return {data:true};}
  };
  runInNewContext(source,{URL,Headers,Response,TextDecoder,console,createClient:()=>db,
    Deno:{env:{get:()=> 'test'},serve:fn=>{serve=fn;}}});
  return {calls,run:(path,body,guest=false)=>serve(new Request('https://example.org/api/admin/'+path,{
    headers:guest?{}:{Authorization:'Bearer example'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})
  }))};
}
test('Console Supabase : aucune rubrique accessible sans les droits requis',async()=>{
  for (const [admin,suspended,guest,status] of [[false,false,true,401],[false,false,false,403],[true,true,false,403]]) {
    const {calls,run}=setup(admin,suspended);
    for(const key of ['stats','members','jobs','reports','reviews','tickets','audit']) {
      assert.equal((await run('console/'+key,null,guest)).status,status);
    }
    assert.equal((await run('console/action',{id,action:'resume',reason:'Changement vérifié'},guest)).status,status);
    assert.equal(calls.length,0);
  }
});
test('Le serveur impose le motif et détermine lui-même l’auteur',async()=>{
  const {calls,run}=setup(true);
  assert.equal((await run('console/action',{id,action:'resume',reason:'court'})).status,400);
  assert.equal((await run('console/action',{id,action:'resume',reason:'Erreur corrigée',actor:'autre'})).status,200);
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].p_actor,id);
});
test('Une décision professionnelle utilise la transaction avec journal',async()=>{
  const {calls,run}=setup(true);
  assert.equal((await run('providers/'+id+'/decision',{decision:'rejected',reason:'court'})).status,400);
  assert.equal((await run('providers/'+id+'/decision',{decision:'approved'})).status,200);
  assert.equal(calls[0][0],'mi_admin_action');
  assert.equal(calls[0][1].p_action,'approve-provider');
});
