const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const R=fs.existsSync(path.join(__dirname,'../src/runner.js'))?require('../src/runner.js'):{};
const spu='3795722043610234968',spu2='3795722043610234969',sku='3705468991113730',sku2='3705468991113986';
const records=()=>[
  {skuId:sku,name:'配置1:A',cents:659900,code:'A',state:'已上架'},
  {skuId:sku2,name:'配置2:B',cents:829900,code:'B',state:'已上架'}
];
function fixture(){
  const state={shop:'测试店',saves:0,opens:0,opened:[],failSave:false,wrongReadback:false,failRead:false,failWrite:false,failClose:false,batchFatal:false,saveRecords:true,readCode:'',writeCode:'',recordsBySpu:new Map([[spu,records()]])};
  let current,working;
  return {state,port:{
    shop:()=>state.shop,
    open:async id=>{state.opens++;state.opened.push(id);if(state.batchFatal)throw Object.assign(Error('页面结构不可用'),{batchFatal:true});current=id;working=structuredClone(state.recordsBySpu.get(id));},
    read:async()=>{if(state.failRead)throw Object.assign(Error('SKU 价格读取超时'),state.readCode?{code:state.readCode}:{});return structuredClone(working);},
    close:async()=>{if(state.failClose)throw Error('窗口未关闭');},
    write:async(_spu,targets)=>{if(state.failWrite)throw Object.assign(Error('SKU 写入超时'),state.writeCode?{code:state.writeCode}:{});for(const t of targets)working.find(r=>r.skuId===t.skuId).cents=t.cents;},
    save:async()=>{state.saves++;if(state.failSave)throw Error('保存超时');if(state.saveRecords)state.recordsBySpu.set(current,structuredClone(working));}
  }};
}
function batchFixture(){const f=fixture();f.state.recordsBySpu.set(spu2,records());f.input=`${spu}\t${sku}\t配置1:A\t6699\n${spu2}\t${sku}\t配置1:A\t6799`;return f;}

test('预检不保存，执行只改目标标价并重新回读',async()=>{
  const f=fixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t6699`);
  assert.equal(f.state.saves,0);await r.execute();assert.equal(f.state.saves,1);assert.equal(f.state.opens,3);
  assert.equal(f.state.recordsBySpu.get(spu)[1].cents,829900);assert.equal(r.results[0].status,'已验证改价');assert.equal(r.summarize().verified,1);
});
test('保存未知或回读不符只标记当前 SPU，不自动重试',async()=>{
  for(const mode of ['failSave','wrongReadback']){const f=fixture();f.state.failSave=mode==='failSave';if(mode==='wrongReadback')f.state.saveRecords=false;const r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t6699`);await r.execute();assert.equal(f.state.saves,1);assert.equal(r.results[0].status,'保存结果待核实');assert.deepEqual(r.summarize().executionFailedSpus.map(x=>x.spu),[spu]);}
});
test('原价已相同则不提交',async()=>{
  const f=fixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t6599`);await r.execute();assert.equal(f.state.saves,0);assert.equal(r.results[0].status,'原标价已相同');
});
test('切店和主动停止仍中止整批，预检后价格变化只跳过当前 SPU',async()=>{
  for(const mode of ['shop','stop']){const f=batchFixture(),r=new R.Runner(f.port);await r.prepare(f.input);if(mode==='shop')f.state.shop='其他店';if(mode==='stop')r.stop();await assert.rejects(()=>r.execute(),/停止|改变/);assert.equal(f.state.saves,0);}
  const f=fixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t6699`);f.state.recordsBySpu.get(spu)[0].cents=600000;await r.execute();assert.equal(f.state.saves,0);assert.equal(r.results[0].status,'执行异常已跳过');assert.match(r.results[0].error,/已变化/);
});
test('多规格预检只跳过对应 SPU，后续商品继续执行',async()=>{
  const f=batchFixture(),baseRead=f.port.read;let reads=0;f.port.read=async(...args)=>{reads++;if(reads===1)throw Object.assign(Error('多规格价格表'),{code:'UNSUPPORTED_MULTI_SPEC'});return baseRead(...args);};const r=new R.Runner(f.port);await r.prepare(f.input);assert.equal(r.ready,true);assert.deepEqual(r.summarize().preflightFailedSpus.map(x=>x.spu),[spu]);
  await r.execute();assert.equal(r.results[0].status,'多规格已跳过');assert.equal(r.results[0].stage,'preflight');assert.equal(r.results[1].status,'已验证改价');assert.equal(f.state.saves,1);
});
test('普通读取或关闭异常只记录当前 SPU 预检失败',async()=>{
  for(const mode of ['read','close']){const f=batchFixture();if(mode==='read'){const baseRead=f.port.read;let reads=0;f.port.read=async(...args)=>{reads++;if(reads===1)throw Error('真实 SKU ID 不可读取');return baseRead(...args);};}else{const baseClose=f.port.close;let closes=0;f.port.close=async()=>{closes++;if(closes<=2)throw Error('窗口未关闭');return baseClose();};}const r=new R.Runner(f.port);await r.prepare(f.input);assert.equal(r.ready,true);assert.equal(r.results[0].stage,'preflight');assert.equal(r.results[0].status,'预检异常已跳过');assert.equal(r.results[1].status,'匹配');assert.deepEqual(f.state.opened,[spu,spu2]);await r.execute();assert.equal(r.results[1].status,'已验证改价');assert.equal(f.state.saves,1);}
});
test('执行写入或回读失败只跳过当前 SPU，后续继续保存',async()=>{
  for(const mode of ['write','readback','multi']){const f=batchFixture(),r=new R.Runner(f.port);await r.prepare(f.input);if(mode==='write'){const baseWrite=f.port.write;let writes=0;f.port.write=async(...args)=>{writes++;if(writes===1)throw Error('SKU 写入超时');return baseWrite(...args);};}if(mode==='multi'){const baseRead=f.port.read;let reads=0;f.port.read=async(...args)=>{reads++;if(reads===1)throw Object.assign(Error('多规格价格表'),{code:'UNSUPPORTED_MULTI_SPEC'});return baseRead(...args);};}if(mode==='readback'){const baseRead=f.port.read;let reads=0;f.port.read=async(...args)=>{reads++;if(reads===2)throw Error('保存后读取超时');return baseRead(...args);};}await r.execute();assert.equal(r.results[0].status,mode==='write'||mode==='multi'?'执行异常已跳过':'保存结果待核实');assert.equal(r.results[0].stage,'execution');assert.equal(r.results[1].status,'已验证改价');assert.equal(f.state.saves,mode==='readback'?2:1);assert.deepEqual(r.summarize().executionFailedSpus.map(x=>x.spu),[spu]);}
});
test('页面级致命异常仍中止整批',async()=>{
  const f=batchFixture(),r=new R.Runner(f.port);f.state.batchFatal=true;await assert.rejects(()=>r.prepare(f.input),/页面结构/);assert.equal(f.state.saves,0);assert.deepEqual(f.state.opened,[spu]);
});
test('同一 SPU 存在无效导入行时整组跳过，其他 SPU 继续',async()=>{
  const f=batchFixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t=5999\n${spu}\t${sku}\t配置1:A\t6699\n${spu2}\t${sku}\t配置1:A\t6799`);
  assert.deepEqual(f.state.opened,[spu2]);assert.equal(r.ready,true);assert.ok(r.results.filter(x=>x.spu===spu).every(x=>x.stage==='preflight'));assert.deepEqual(r.summarize().preflightFailedSpus.map(x=>x.spu),[spu]);await r.execute();assert.equal(f.state.saves,1);assert.equal(r.results.find(x=>x.spu===spu2).status,'已验证改价');
});
test('同一 SPU 有一行匹配失败时整组不执行',async()=>{
  const f=fixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t${sku}\t配置1:A\t6699\n${spu}\t15728\t不存在的简称\t6999`);
  assert.equal(r.ready,true);assert.equal(r.groups.length,0);assert.ok(r.results.every(x=>x.stage==='preflight'));assert.ok(r.results.every(x=>x.status!=='匹配'));assert.deepEqual(r.summarize().preflightFailedSpus.map(x=>x.spu),[spu]);await assert.rejects(()=>r.execute(),/没有可执行/);assert.equal(f.state.saves,0);
});
test('不同 SPU 下相同 SKU 也按各商品隔离匹配和改价',async()=>{
  const stores=new Map([[spu,[{skuId:sku,name:'页面简称A',cents:500000,code:'A',state:'已上架'}]],[spu2,[{skuId:sku,name:'页面简称B',cents:510000,code:'A',state:'已上架'}]]]);let current,working;const saves=[];
  const r=new R.Runner({shop:()=>'测试店',open:async id=>{current=id;working=structuredClone(stores.get(id));},read:async()=>structuredClone(working),close:async()=>{},write:async(id,targets)=>{assert.equal(id,current);targets.forEach(t=>working.find(x=>x.skuId===t.skuId).cents=t.cents);},save:async()=>{saves.push(current);stores.set(current,structuredClone(working));}});
  await r.prepare(`${spu}\t${sku}\t表格简称A\t5999\n${spu2}\t${sku}\t表格简称B\t6999`);await r.execute();assert.deepEqual(saves,[spu,spu2]);assert.equal(stores.get(spu)[0].cents,599900);assert.equal(stores.get(spu2)[0].cents,699900);
});
test('无效 ID 保留原值跳过，后续有效商品继续保存',async()=>{
  const f=fixture();f.state.recordsBySpu.set('3900000000000000003',records());const r=new R.Runner(f.port);await r.prepare(`3900000000000000003\t15728\t配置一\t5899\n${spu}\t${sku}\t配置1:A\t6699\n3.8246E18\t${sku}\t坏SPU\t5999`);
  assert.equal(r.results.length,3);const invalid=r.results.filter(x=>x.importError||x.status==='ID 和简称未匹配已跳过');assert.equal(invalid.length,2);assert.equal(invalid.find(x=>x.skuId==='15728').inputSkuId,'15728');assert.equal(f.state.opens,2);await r.execute();assert.equal(f.state.saves,1);assert.equal(r.results.find(x=>x.status==='已验证改价').spu,spu);
});
test('ID 和简称均无效时显示异常且零保存',async()=>{
  const f=fixture(),r=new R.Runner(f.port);await r.prepare(`${spu}\t15728\t配置一\t5899`);assert.equal(r.results[0].status,'ID 和简称未匹配已跳过');assert.equal(f.state.opens,1);await assert.rejects(()=>r.execute(),/没有可执行/);assert.equal(f.state.saves,0);
});
test('短 SKU 按简称命中后用页面真实 ID 写入并回读',async()=>{
  const f=fixture(),baseWrite=f.port.write;let written;f.port.write=async(_spu,targets)=>{written=targets[0].skuId;return baseWrite(_spu,targets);};const r=new R.Runner(f.port);await r.prepare(`${spu}\t15728\t配置1:A\t6699`);assert.equal(r.results[0].matchMethod,'SPU + 简称');assert.equal(r.results[0].inputSkuId,'15728');await r.execute();assert.equal(written,sku);assert.equal(r.results[0].status,'已验证改价');assert.equal(f.state.saves,1);
});
