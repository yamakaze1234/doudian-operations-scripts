const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const R=fs.existsSync(path.join(__dirname,'../src/runner.js'))?require('../src/runner.js'):{};
function setup(){const stats={saves:0,opens:0,shop:'测试店',failSave:false};const saved={spu:'3797174109784375687',total:10,rows:[{skuId:'3704940559033091',name:'配置1:A',stock:7,presale:[]},{skuId:'3704940559033092',name:'配置2:B',stock:3,presale:[]}]};let working;
  return {stats,saved,port:{shop:()=>stats.shop,open:async()=>{stats.opens++;working=structuredClone(saved);},read:()=>structuredClone(working),close:async()=>{},zero:async(_spu,ids)=>{for(const r of working.rows)if(ids.includes(r.skuId)){r.stock=0;r.presale=[];}working.total=working.rows.reduce((v,r)=>v+r.stock,0);},save:async()=>{stats.saves++;if(stats.failSave)throw Error('保存结果未知');Object.assign(saved,structuredClone(working));}}};}
function batchSetup(){
  const ids=['3797174109784375687','3797174109784375688','3797174109784375689'];const stores=new Map(ids.map((id,i)=>[id,{spu:id,total:i+1,rows:[{skuId:`37049405590330${91+i}`,name:'同简称',stock:i+1,presale:[]}]} ]));
  const stats={shop:'测试店',opens:[],closes:[],saves:[],failOpenSpu:'',readFailureSpu:'',saveFailureSpu:''};let current='',working=null;
  const port={
    shop:()=>stats.shop,
    open:async spu=>{stats.opens.push(spu);if(stats.failOpenSpu===spu)throw Error('查询未找到该商品');current=spu;working=structuredClone(stores.get(spu));},
    read:()=>{if(stats.readFailureSpu===current)throw Error('库存结构异常');return structuredClone(working);},
    close:async()=>{stats.closes.push(current);current='';working=null;},
    zero:async(_spu,skuIds)=>{for(const row of working.rows)if(skuIds.includes(row.skuId)){row.stock=0;row.presale=[];}working.total=working.rows.reduce((n,row)=>n+row.stock,0);},
    save:async()=>{stats.saves.push(current);if(stats.saveFailureSpu===current)throw Error('保存结果未知');stores.set(current,structuredClone(working));current='';working=null;}
  };
  return {ids,stores,stats,port};
}
test('预检不保存，执行后重新打开回读，非目标保留',async()=>{assert.equal(typeof R.Runner,'function');const f=setup();const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A');assert.equal(f.stats.saves,0);await r.execute();assert.equal(f.stats.saves,1);assert.equal(f.stats.opens,3);assert.equal(f.saved.rows[1].stock,3);assert.equal(r.results[0].status,'已验证清零');});
test('歧义或未匹配目标不提交保存',async()=>{assert.equal(typeof R.Runner,'function');const f=setup();const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t不存在');await assert.rejects(()=>r.execute());assert.equal(f.stats.saves,0);});
test('预检后库存改变的SPU跳过执行并记录原因',async()=>{assert.equal(typeof R.Runner,'function');const f=setup();const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A');f.saved.rows[0].stock=6;await r.execute();assert.equal(f.stats.saves,0);assert.equal(r.results[0].status,'执行异常已跳过');assert.match(r.results[0].error,/库存或 SKU 已变化/);});
test('店铺切换或停止不会保存',async()=>{assert.equal(typeof R.Runner,'function');for(const action of ['shop','stop']){const f=setup();const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A');if(action==='shop')f.stats.shop='其他店';else r.stop();await assert.rejects(()=>r.execute());assert.equal(f.stats.saves,0);}});
test('保存异常只尝试一次并标记待核实',async()=>{assert.equal(typeof R.Runner,'function');const f=setup();const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A');f.stats.failSave=true;await r.execute();assert.equal(f.stats.saves,1);assert.equal(r.results[0].status,'保存结果待核实');});
test('已经清零的SKU不会重复保存',async()=>{assert.equal(typeof R.Runner,'function');const f=setup();f.saved.rows[0].stock=0;f.saved.total=3;const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A');await r.execute();assert.equal(f.stats.saves,0);assert.equal(r.results[0].status,'原库存已为零');});
test('增加现货库存按原数累加，预售及非目标不变，回读后不能再次执行',async()=>{
 const f=setup();f.saved.rows[0].presale=[{label:'3天内',value:2}];f.saved.total=12;
 // Supply an independent port with staged state so the test also checks zero preflight writes.
 let state;f.port.open=async()=>{state=structuredClone(f.saved);};f.port.read=()=>structuredClone(state);
 f.port.add=async(_spu,targets)=>{for(const t of targets)state.rows.find(r=>r.skuId===t.skuId).stock+=t.quantity;state.total+=targets.reduce((n,t)=>n+t.quantity,0);};
 f.port.save=async()=>{f.stats.saves++;Object.assign(f.saved,structuredClone(state));};
 const r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A',{mode:'add',quantity:5});
 assert.equal(f.saved.rows[0].stock,7);assert.equal(r.results[0].targetStock,12);
 await r.execute();assert.equal(f.saved.rows[0].stock,12);assert.equal(f.saved.rows[1].stock,3);assert.equal(f.saved.rows[0].presale[0].value,2);assert.equal(r.results[0].status,'已验证添加');assert.equal(f.stats.saves,1);await assert.rejects(()=>r.execute());
});
test('添加数量必须为正整数，超范围在预检拦截',async()=>{
 for(const quantity of [0,-1,1.5,'1e2',10000001]){const f=setup();const r=new R.Runner(f.port);await assert.rejects(()=>r.prepare('3797174109784375687\t配置1:A',{mode:'add',quantity}));assert.equal(f.stats.saves,0);}
 const f=setup();const r=new R.Runner(f.port);await assert.doesNotReject(()=>r.prepare('3797174109784375687\t配置1:A',{mode:'add',quantity:10000000}));assert.equal(f.stats.saves,0);
});

test('无预售档位在预检标记跳过，数量无效拒绝预检',async()=>{
 const f=setup(),r=new R.Runner(f.port);await r.prepare('3797174109784375687\t配置1:A',{mode:'presale',quantity:4});assert.equal(r.results[0].status,'预售不可用');await assert.rejects(()=>r.execute());assert.equal(f.stats.saves,0);
 await assert.rejects(()=>r.prepare('3797174109784375687\t配置1:A',{mode:'presale',quantity:0}));
});

test('单个SPU预检异常时标记跳过，后续SPU继续预检和执行',async()=>{
 const f=batchSetup();f.stats.failOpenSpu=f.ids[0];const r=new R.Runner(f.port);
 await r.prepare(`${f.ids[0]}\t同简称\n${f.ids[1]}\t同简称`);
 assert.deepEqual(r.results.map(x=>x.status),['预检异常已跳过','匹配']);assert.equal(r.groups.length,1);assert.equal(r.ready,true);assert.equal(r.summary.total,2);assert.equal(r.summary.pending,1);assert.equal(r.summary.skipped,1);assert.deepEqual(r.summary.preflightFailedSpus.map(x=>x.spu),[f.ids[0]]);
 await r.execute();assert.deepEqual(f.stats.saves,[f.ids[1]]);assert.equal(r.results[1].status,'已验证清零');
});

test('无效SPU行直接跳过，不阻断后续有效SPU',async()=>{
 const f=batchSetup();const r=new R.Runner(f.port);await r.prepare(`3.797174109784E+18\t坏SPU\n${f.ids[0]}\t同简称`);
 assert.deepEqual(r.results.map(x=>x.status),['预检异常已跳过','匹配']);assert.deepEqual(f.stats.opens,[f.ids[0]]);await r.execute();assert.deepEqual(f.stats.saves,[f.ids[0]]);
});

test('单个SPU执行核对异常时关闭窗口并跳过，后续SPU继续保存',async()=>{
 const f=batchSetup();const r=new R.Runner(f.port);await r.prepare(`${f.ids[0]}\t同简称\n${f.ids[1]}\t同简称`);
 f.stats.readFailureSpu=f.ids[0];await r.execute();
 assert.deepEqual(f.stats.saves,[f.ids[1]]);assert.deepEqual(r.results.map(x=>x.status),['执行异常已跳过','已验证清零']);assert.ok(f.stats.closes.includes(f.ids[0]));assert.equal(r.summary.skipped,1);assert.equal(r.summary.verified,1);
});

test('单个SPU保存结果未知时标记待核实并继续汇总后续SPU',async()=>{
 const f=batchSetup();const r=new R.Runner(f.port);await r.prepare(`${f.ids[0]}\t同简称\n${f.ids[1]}\t同简称`);
 f.stats.saveFailureSpu=f.ids[0];await r.execute();
 assert.deepEqual(f.stats.saves,[f.ids[0],f.ids[1]]);assert.deepEqual(r.results.map(x=>x.status),['保存结果待核实','已验证清零']);assert.equal(r.summary.needsVerification,1);assert.equal(r.summary.verified,1);
});

test('批次最终分别汇总预检失败SPU和执行失败SPU，成功数据照常执行',async()=>{
 const f=batchSetup();f.stats.failOpenSpu=f.ids[0];const r=new R.Runner(f.port);
 await r.prepare(`${f.ids[0]}\t同简称\n${f.ids[1]}\t同简称\n${f.ids[2]}\t同简称`);
 assert.equal(r.ready,true);assert.equal(r.results.filter(x=>x.status==='匹配').length,2);assert.deepEqual(r.summary.preflightFailedSpus.map(x=>x.spu),[f.ids[0]]);assert.deepEqual(r.summary.executionFailedSpus,[]);
 f.stats.readFailureSpu=f.ids[1];await r.execute();
 assert.deepEqual(r.summary.preflightFailedSpus.map(x=>x.spu),[f.ids[0]]);assert.deepEqual(r.summary.executionFailedSpus.map(x=>x.spu),[f.ids[1]]);assert.equal(r.summary.verified,1);assert.deepEqual(f.stats.saves,[f.ids[2]]);
 const details=r.failureDetailsText();assert.match(details,new RegExp(`预检失败 SPU（1）：\\n${f.ids[0]}：查询未找到该商品`));assert.match(details,new RegExp(`执行失败 SPU（1）：\\n${f.ids[1]}：库存结构异常`));
});
