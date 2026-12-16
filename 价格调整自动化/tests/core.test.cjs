const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const C=fs.existsSync(path.join(__dirname,'../src/core.js'))?require('../src/core.js'):{};
const spu='3795722043610234968',sku='3705468991113730';
test('数字开头中文分组标题在三列和Markdown表中跳过',()=>{
 for(const input of [`SPU\t简称\t售价\n201黑色3900000000000000001\t\t\n${spu}\t配置1:A\t5399\n201白色3900000000000000002\t\t\n${spu}\t配置2:B\t6299`,`| SPU | 简称 | 售价 |\n| --- | --- | --- |\n| **201黑色3900000000000000001** | | |\n| ${spu} | 配置1:A | 5399 |\n| 201白色3900000000000000002 | | |\n| ${spu} | 配置2:B | 6299 |`]){const rows=C.parse(input);assert.equal(rows.length,2);assert.equal(rows[0].spu,spu);assert.equal(rows[1].cents,629900);assert.ok(rows.every(r=>r.skuId===''));}
});
test('有数据的中文无效ID不跳过，缺内容的数字ID不当标题',()=>{
 for(const input of [`201黑色${spu}\t配置1:A\t5399`,`${spu}\t\t`,`3.795722E18\t\t`,`123\t\t`])assert.throws(()=>C.parse(input));
});
test('四列导入保持长ID并以分保存标价',()=>{assert.equal(typeof C.parse,'function');const [r]=C.parse(`${spu}\t${sku}\t配置1:A\t6599.99`);assert.equal(r.spu,spu);assert.equal(r.skuId,sku);assert.equal(r.cents,659999);});
test('表头多列表格按列名取售价忽略可销与配置列',()=>{assert.equal(typeof C.parse,'function');const [r]=C.parse(`SPU\tSKU\t配置\t简称\t可销\t售价\n${spu}\t${sku}\t\t配置1:A\t4\t6599`);assert.equal(r.cents,659900);});
test('旧三列可导入供展示；引号内换行可解析',()=>{assert.equal(typeof C.parse,'function');const [r]=C.parse(`${spu}\t"配置1:A\n丨豪华版"\t6599`);assert.equal(r.skuId,'');assert.match(r.name,/豪华版/);});
test('金额拒绝零负数超过两位小数公式和科学计数，ID不接受科学计数',()=>{assert.equal(typeof C.parse,'function');for(const price of ['0','-1','1.001','1e3','=1+1','NaN'])assert.throws(()=>C.parse(`${spu}\t${sku}\t配置1:A\t${price}`));assert.throws(()=>C.parse(`3.795722E18\t${sku}\t配置1:A\t6599`));});
test('重复目标同价去重，冲突价格拒绝',()=>{assert.equal(typeof C.parse,'function');assert.equal(C.parse(`${spu}\t${sku}\t配置1:A\t6599\n${spu}\t${sku}\t配置1:A\t6599.00`).length,1);assert.throws(()=>C.parse(`${spu}\t${sku}\t配置1:A\t6599\n${spu}\t${sku}\t配置1:A\t6600`));});
test('SKU ID定位不受名称差异影响',()=>{assert.equal(typeof C.match,'function');const catalog=[{skuId:sku,name:'配置1:A',cents:700000}];const good=C.match(C.parse(`${spu}\t${sku}\t配置1： A\t6599`),catalog);assert.equal(good[0].status,'匹配');assert.equal(good[0].before.cents,700000);assert.equal(C.match(C.parse(`${spu}\t${sku}\t配置1:B\t6599`),catalog)[0].status,'匹配');});
test('无SKU按完整简称唯一匹配',()=>{const catalog=[{skuId:sku,name:'配置1:A',cents:1}];assert.equal(C.match(C.parse(`${spu}\t配置1:A\t6599`),catalog)[0].status,'匹配');});
test('错SKU按简称匹配；同ID不同简称保留供后续匹配',()=>{const catalog=[{skuId:sku,name:'配置1:A',cents:1}];assert.equal(C.match(C.parse(`${spu}\t3705468991113986\t配置1:A\t6599`),catalog)[0].status,'匹配');assert.equal(C.parse(`${spu}\t${sku}\t旧简称\t6599\n${spu}\t${sku}\t新简称\t6599`).length,2);});

test('原表五六列取末列售价，跳过空白简称列及分组',()=>{
 const rows=C.parse(`酷冷480黑${spu}\t　\t　\t　\t　\t　\n${spu}\t${sku}\t\t配置1:A\t58\t5999\n　\t　\t　\n${spu}\t${sku}1\t配置2:B\t0\t7599`);
 assert.equal(rows.length,2);assert.equal(rows[0].name,'配置1:A');assert.equal(rows[0].cents,599900);assert.equal(rows[1].cents,759900);assert.equal(rows[0].spu,spu);
});
test('Markdown加粗实体空白与分隔线兼容用户原表',()=>{
 const rows=C.parse(`| **酷冷480黑${spu}** | **&#x3000;** | 　 | **&#x3000;** | 　 | **&#x3000;** |\n| --- | --- | - | --- | --- | --- |\n| **${spu}** | **${sku}** | | **配置8：14600KF+5060Ti   16G+32G+1T丨标准版** | 0 | **12599&#x20;** |\n| **&#x3000;** | **&#x3000;** | | | | |`);
 assert.equal(rows.length,1);assert.equal(rows[0].cents,1259900);assert.equal(rows[0].skuId,sku);assert.match(rows[0].name,/配置8/);
});
test('末列缺失售价不回退库存，缺失简称和无效数据仍拒绝',()=>{
 assert.throws(()=>C.parse(`${spu}\t${sku}\t配置1:A\t58\t`));
 assert.throws(()=>C.parse(`${spu}\t${sku}\t\t\t5999`));
 assert.throws(()=>C.parse(`${spu}\t${sku}\t配置1:A\t58\t=5999`));
});
test('ID优先，简称指向另一SKU时仍选择ID',()=>{const catalog=[{skuId:sku,name:'A',cents:1},{skuId:'3705468991113986',name:'B',cents:2}];const [r]=C.match(C.parse(`${spu}\t${sku}\tB\t5999`),catalog);assert.equal(r.skuId,sku);assert.equal(r.matchMethod,'SPU + SKU ID');});
test('短ID、空ID和未命中ID均可按完整简称回退，歧义和部分名称跳过',()=>{const catalog=[{skuId:sku,name:'配置1:A',cents:1}];for(const id of ['15728','','3705468991113986']){const [r]=C.match(C.parse(`${spu}\t${id}\t配置1： A\t5999`,{allowSkuFallback:true}),catalog);assert.equal(r.skuId,sku);assert.equal(r.inputSkuId,id);assert.equal(r.matchMethod,'SPU + 简称');}const req=C.parse(`${spu}\t15728\t配置1:A\t5999`,{allowSkuFallback:true});assert.equal(C.match(req,[...catalog,{skuId:'3705468991113986',name:'配置1:A',cents:2}])[0].status,'简称不唯一已跳过');assert.equal(C.match([{...req[0],name:'配置1'}],catalog)[0].status,'ID 和简称未匹配已跳过');});
test('ID与简称两种输入命中同一真实SKU时拦截价格冲突',()=>{const req=C.parse(`${spu}\t${sku}\t其他简称\t5999\n${spu}\t15728\t配置1:A\t6999`,{allowSkuFallback:true});assert.ok(C.match(req,[{skuId:sku,name:'配置1:A',cents:1}]).every(r=>r.status==='目标价格冲突'));});
test('容错导入将空简称、坏金额和冲突行标为预检失败',()=>{
 const rows=C.parse(`${spu}\t${sku}\t配置1:A\t5999\n${spu}\t${sku}\t配置1:B\t=6999\n${spu}\t${sku}\t\t6999\n${spu}\t${sku}\t配置1:A\t6000`,{skipInvalidIds:true,skipInvalidRows:true,allowSkuFallback:true});
 assert.equal(rows.filter(r=>r.importError).length,4);
 assert.ok(rows.filter(r=>r.importError).every(r=>r.stage===undefined&&/第 \d+ 行/.test(r.error)));
});
