const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const C=fs.existsSync(require('node:path').join(__dirname,'../src/core.js'))?require('../src/core.js'):{};
const spu='3797174109784375687';
test('19位SPU保持原字符串，支持Excel标题和带换行引号',()=>{
  assert.equal(typeof C.parse,'function');
  const rows=C.parse(`SPU\t简称\r\n${spu}\t"配置19：270K+5070Ti+48G+1T\n丨豪华版"`);
  assert.equal(rows[0].spu,spu);assert.match(rows[0].name,/豪华版/);
});
test('拒绝科学计数法、空名称和多余列',()=>{
  assert.equal(typeof C.parse,'function');
  for(const text of ['3.797174109784E+18\t配置19',`${spu}\t`,`${spu}\tSKU\t名称\t多余列`]) assert.throws(()=>C.parse(text));
});
test('批量预检可将无效SPU保留为跳过项，后续有效行继续解析',()=>{
  const rows=C.parse(`3.797174109784E+18\t坏SPU\n${spu}\t配置19:A`,{allowInvalid:true});
  assert.equal(rows.length,2);assert.equal(rows[0].status,'预检异常已跳过');assert.match(rows[0].error,/商品 ID 无效/);assert.equal(rows[1].spu,spu);
});
test('同商品重复输入合并，不合并跨SPU同名',()=>{
  assert.equal(typeof C.parse,'function');
  assert.equal(C.parse(`${spu}\t配置19：A\n${spu}\t配置19: A\n3797174109784375688\t配置19:A`).length,2);
});
test('全半角、空白及竖线差异可匹配，型号与容量差异不可匹配',()=>{
  assert.equal(typeof C.normalize,'function');
  assert.equal(C.normalize('配置19：270K+5070Ti+48G+1T 丨豪华版'),C.normalize('配置19: 270k+5070ti+48G+1T | 豪华版'));
  for(const [a,b] of [['5090','5090 D'],['48G','48GB'],['1T','2T'],['配置1:A','配置11:A']]) assert.notEqual(C.normalize(a),C.normalize(b));
});
test('只接受唯一真实SKU，歧义与缺失不写入',()=>{
  assert.equal(typeof C.match,'function');
  const requested=[{spu,name:'配置1:A'},{spu,name:'配置2:B'}];
  const result=C.match(requested,[{skuId:'3704940559033090',name:'配置1：A'},{skuId:'3704940559033346',name:'配置1:A'}]);
  assert.deepEqual(result.map(r=>r.status),['歧义','未匹配']);
  assert.throws(()=>C.match(requested,[{skuId:'0',name:'配置1:A'}]));
});
test('唯一匹配保留真实SKU ID',()=>{
  assert.equal(typeof C.match,'function');
  assert.equal(C.match([{spu,name:'配置1:A'}],[{skuId:'3704940559033090',name:'配置1:A'}])[0].skuId,'3704940559033090');
});
test('支持三列和按表头定位，保留文本 ID，兼容两列',()=>{
 const id='3704940559033090';assert.equal(C.parse(`${spu}\t${id}\t旧简称`)[0].skuId,id);
 assert.equal(C.parse(`简称\tSKU ID\t商品ID\t备注\n配置1:A\t'${id}\t${spu}\t忽略`)[0].skuId,id);
 assert.equal(C.parse(`${spu}\t配置1:A`)[0].skuId,'');
 assert.throws(()=>C.parse(`SPU\tSKU\tSKU ID\t简称\n${spu}\t${id}\t${id}\tA`),/重复/);
});
test('SKU 优先，即使简称指向另一个 SKU 仍以 ID 为准；未命中再用唯一简称',()=>{
 const catalog=[{skuId:'3704940559033090',name:'A'},{skuId:'3704940559033091',name:'B'}];
 const a=C.match(C.parse(`${spu}\t3704940559033090\tB`),catalog)[0];assert.equal(a.skuId,catalog[0].skuId);assert.equal(a.nameDifferent,true);assert.equal(a.matchMethod,'SPU + SKU ID');
 for(const id of ['3704940559033999','3.704E+15','']){const r=C.match(C.parse(`${spu}\t${id}\tB`),catalog)[0];assert.equal(r.skuId,catalog[1].skuId);assert.equal(r.matchMethod,'SPU + 简称');}
 const missing=C.match(C.parse(`${spu}\t3704940559033999\tC`),catalog)[0];assert.equal(missing.status,'未匹配');assert.equal(missing.skuId,'');
});
test('同名不同 ID 保留；不同输入命中同一真实 SKU 只执行一次',()=>{
 const rows=C.parse(`${spu}\t3704940559033090\tA\n${spu}\t3704940559033091\tA\n${spu}\t\tB`);
 assert.equal(rows.length,3);const result=C.match(rows,[{skuId:'3704940559033090',name:'A'},{skuId:'3704940559033091',name:'B'}]);
 assert.deepEqual(result.map(r=>r.status),['匹配','匹配','重复目标已合并']);
});
