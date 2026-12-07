const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../docs/js/store.js'), 'utf8');
const fixture = {v:1,nextId:99,user:{name:'Synthetic',budget:500},categories:[],subscriptions:[{id:7,name:'Synthetic subscription'}],payments:[]};

function client(values, fault, session = new Map(), writes = []) {
  const cw = {
    getItem: (key, cb) => fault?.('getItem', key, cb) || cb(null, values.get(key) ?? ''),
    getItems: (keys, cb) => fault?.('getItems', keys, cb) || cb(null, Object.fromEntries(keys.map(k => [k, values.get(k) ?? '']))),
    getKeys: cb => fault?.('getKeys', null, cb) || cb(null, [...values.keys()]),
    setItem: (key, v, cb) => {writes.push(['set',key]);values.set(key,v);cb(null,true)},
    removeItems: (keys, cb) => {writes.push(['remove',keys]);keys.forEach(k=>values.delete(k));cb(null,true)}
  };
  return vm.runInNewContext(source + '\nStore;', {
    window:{Telegram:{WebApp:{initData:'synthetic',initDataUnsafe:{user:{id:1234,first_name:'Test'}},isVersionAtLeast:()=>true,CloudStorage:cw}}},
    sessionStorage:{getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v)}
  });
}
function existing(){return new Map([['subly_n','1'],['subly_0',JSON.stringify(fixture)]])}
test('transient CloudStorage failure causes zero writes even for concurrent loads; retry retains subscription',async()=>{
 const values=existing(),writes=[]; let fail=true;
 const store=client(values,(method,key,cb)=>{if(fail&&method==='getItem'){cb('unavailable');return true}},new Map(),writes);
 const pair=await Promise.allSettled([store.load(),store.load()]);
 assert.ok(pair.every(r=>r.status==='rejected'));
 assert.deepEqual(writes,[]);
 fail=false;
 assert.equal((await store.load()).subscriptions[0].name,'Synthetic subscription');
 assert.equal((await client(values,null,new Map(),writes).load()).subscriptions.length,1);
 assert.deepEqual(writes,[]);
});
test('partial reads do not become empty data and do not write',async()=>{
 const values=existing(),writes=[];
 values.set('subly_n','2');
 const store=client(values,null,new Map(),writes);
 await assert.rejects(store.load());
 assert.deepEqual(writes,[]);
 values.set('subly_n','1');
 assert.equal((await store.load()).subscriptions.length,1);
});
test('a missing marker with orphaned chunks is not a new account',async()=>{
 const values=existing(),writes=[];
 values.delete('subly_n');
 await assert.rejects(client(values,null,new Map(),writes).load());
 assert.deepEqual(writes,[]);
});
test('only a clean cloud account initializes normally',async()=>{
 const values=new Map(),writes=[];
 assert.equal((await client(values,null,new Map(),writes).load()).subscriptions.length,0);
 assert.equal(values.get('subly_n'),'1');
 assert.deepEqual(writes.map(x=>x[1]),['subly_0','subly_n']);
});
test('a parseable but invalid session cache falls back to cloud without writes',async()=>{
 const writes=[];
 const restored=await client(existing(),null,new Map([['subly_cache_tg1234','{}']]),writes).load();
 assert.equal(restored.subscriptions.length,1);
 assert.deepEqual(writes,[]);
});
