// 使用合成商品、合成绑定和本地拦截的图片。绝不向线上提交请求。
const { chromium }=require(process.env.PW_CORE||'playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
const script=require('node:fs').readFileSync(path.join(__dirname,'抖店详情图定位.user.js'),'utf8');
async function run(channel){
 const browser=await chromium.launch({channel,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:920}});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on('dialog',d=>{errors.push('出现弹窗');d.dismiss();});
  page.on('pageerror',e=>errors.push(e.message));
  const html='<meta charset=utf-8><header data-shop-name="演示店">演示店</header><div attr-field-id="上市时间"><input value="000123"></div><div id="skuValue-款式"><input value="样品"></div><section data-detail-images>'+
   Array.from({length:30},(_,i)=>'<img width=120 height=120 src="https://img.test/'+i+'">').join('')+'</section>';
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>'}));
  await page.goto('https://fxg.jinritemai.com/ffa/g/create?product_id=123');
  await page.evaluate(()=>{
   const spec_detail=[{name:'款式',spec_values:Array.from({length:20},(_,i)=>({id:String(i+1),name:'款式'+i,img_url:'https://img.test/'+i}))}];
   const sku_detail=spec_detail[0].spec_values.map(c=>({sku_id:String(1000+Number(c.id)),spec_detail_ids:[c.id]}));
   const editor={originData:{product_id:'123',sku_detail},form:{nodeArray:k=>({state:{value:({spec_detail,sku_detail})[k]}})}};
   document.querySelector('[id^=skuValue]').__reactFiber$demo={memoizedState:{memoizedState:[null,[null,editor]]}};
   window.calls=0;window.mode='none';window.store={};window.lastLookupTimeout=0;window.lastConfirm='';window.lastIngest=null;window.lookupShops=[];window.expectedSpu='000123';
   window.GM_getValue=(k,d)=>k in store?store[k]:(mode==='none'?d:JSON.stringify({uid:'demo',version:'0.2.95',code:'23456:'+('1'.repeat(64))}));
   window.GM_setValue=(k,v)=>{store[k]=v;};
   window.GM_xmlhttpRequest=o=>{
    if(o.url.includes('/bridge/handshake/')){
     const hs={ok:true,protocolVersion:2,workbench:{appVersion:'0.2.95'},account:{uid:'u_jonsbo',displayName:'乔思伯运营',writableShops:['jonsbo','intel']},acceptedSchemas:['doudian.detail-map.v1'],minScriptVersions:{'doudian.detail-map':'0.3.8'}};
     return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify(hs)}),0);
    }
    if(o.url.includes('/bridge/ingest/')){
     const body=JSON.parse(o.data);
     window.lastIngest=body;
     const res={ok:true,status:'saved',matchedProductName:'测试主机',shopName:body.payload.shop,configCount:body.payload.counts[0],imageCount:body.payload.detail.length,accountDisplayName:'乔思伯运营',workbenchVersion:'0.2.95'};
     return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify(res)}),0);
    }
    calls++;
    window.lastLookupTimeout=o.timeout;
    const reqBody=JSON.parse(o.data);
    window.lookupShops.push(reqBody.payload.shop);
    if(o.timeout!==6000||!o.url.endsWith('/bridge/lookup')||reqBody.payload.spu!==window.expectedSpu||reqBody.scriptVersion!=='0.3.8')window.invalid=true;
    if(mode==='offline')return o.ontimeout();
    if(mode==='neterr')return o.onerror();
    if(mode==='abort')return o.onabort();
    // 默认夹具（模拟旧版工作台 v0.2.94：无 versions/versionCounts，仅 counts + configs）
    let configs=Array.from({length:21},(_,i)=>({id:'c'+i,number:i+1,name:i===20?'颜值升级包':'样品'+i,versionIndex:i<16?0:1,hasSku:i!==20}));
    let response={ok:true,status:'unique',productName:reqBody.payload.shop==='乔思伯官方旗舰店'?'乔思伯测试主机':'合成样品',spu:'000123',counts:[16,4],configs,autoSkippedConfigIds:['c20'],savedMap:{exists:false}};
    if(mode==='twenty'){
     configs=Array.from({length:20},(_,i)=>({id:'t'+i,number:i+1,name:'配置'+(i+1),versionIndex:0,hasSku:i===0}));
     response={ok:true,status:'unique',productName:'20套普通主机',spu:'000123',counts:[20,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='singleNamed'){
     configs=Array.from({length:12},(_,i)=>({id:'s'+i,number:i+1,name:'配置'+(i+1),version:'单品标准版',versionIndex:0,hasSku:true}));
     response={ok:true,status:'unique',productName:'单品标准主机',spu:'000123',versions:['单品标准版'],versionCounts:[12],counts:[12,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='dualGrouped'){
     // 旧版工作台 v0.2.94 兼容夹具（无 versions/versionCounts）：顺序双版「进阶版」与「进阶版32G+1T」
     const hw=['12490F | 无卡','12600KF | 无卡','13400F | 无卡','13600KF | 无卡','14400F | 无卡','14600KF | 无卡','7500F | 无卡','7700 | 无卡','9600X | 无卡','9700X | 无卡'];
     configs=[
      ...Array.from({length:10},(_,i)=>({id:'v1_'+i,number:i+1,name:'配置'+(i+1),version:'进阶版',hardwareSummary:hw[i],shortName:'配置'+(i+1)+'：'+hw[i]+' 进阶版',versionIndex:0,workspaceOrder:i+1,hasSku:true})),
      ...Array.from({length:10},(_,i)=>({id:'v2_'+i,number:i+11,name:'配置'+(i+1),version:'进阶版32G+1T',hardwareSummary:hw[i],shortName:'配置'+(i+1)+'：'+hw[i]+' 进阶版32G+1T',versionIndex:1,workspaceOrder:i+11,hasSku:true}))
     ];
     response={ok:true,status:'unique',productName:'Z20双版主机',spu:'000123',counts:[10,10],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='aChongbangRuns'||mode==='aChongbangAuto'){
     // P0 回归夹具（A冲榜新）：配置1..8 标准版 + 配置9 标准版主播推荐 + 配置10..22 标准版 + 配置23 进阶版主播推荐
     const mk=(n,ver,vi)=>({id:'a_'+n,number:n,name:'配置'+n,version:ver,shortName:'配置'+n+' · '+ver,versionIndex:vi,hasSku:true});
     configs=[
      ...Array.from({length:8},(_,i)=>mk(i+1,'标准版',0)),
      mk(9,'标准版主播推荐',1),
      ...Array.from({length:13},(_,i)=>mk(i+10,'标准版',0)),
      mk(23,'进阶版主播推荐',2)
     ];
     response={
      ok:true,status:'unique',productName:'A冲榜新',spu:'1234567890123456787',
      versions:['标准版','标准版主播推荐','进阶版主播推荐'],
      ...(mode==='aChongbangRuns'?{versionRuns:[
       {version:'标准版',versionIndex:0,count:8},
       {version:'标准版主播推荐',versionIndex:1,count:1},
       {version:'标准版',versionIndex:0,count:13},
       {version:'进阶版主播推荐',versionIndex:2,count:1}
      ]}:{}),
      counts:[23,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}
     };
    }
    if(mode==='tripleV295'){
     // 新版工作台 v0.2.95 3 版夹具（versions + versionCounts）
     const vers=['基础版','高级版','豪华版'], sizes=[4,5,3];
     configs=[];
     let n=1;
     vers.forEach((ver,vi)=>{
      for(let i=0;i<sizes[vi];i++){
       configs.push({id:'tr_'+vi+'_'+i,number:n++,name:'配置'+(i+1),version:ver,shortName:'配置'+(i+1)+' · '+ver,versionIndex:vi,hasSku:true});
      }
     });
     response={ok:true,status:'unique',productName:'三版主机',spu:'000123',versions:vers,versionCounts:sizes,counts:[12,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='quadV295'){
     // 新版工作台 v0.2.95 4 版夹具（含超长版本名 + XSS 字符转义回归）
     const vers=['青春入门版','标准主力版','高级水冷进阶超长版本名称测试','豪华旗舰<img src=x onerror=alert(1)>版'], sizes=[3,4,3,2];
     configs=[];
     let n=1;
     vers.forEach((ver,vi)=>{
      for(let i=0;i<sizes[vi];i++){
       configs.push({id:'qd_'+vi+'_'+i,number:n++,name:'配置'+(i+1),version:ver,shortName:'配置'+(i+1)+' · '+ver,versionIndex:vi,hasSku:true});
      }
     });
     response={ok:true,status:'unique',productName:'四版超长名主机',spu:'000123',versions:vers,versionCounts:sizes,counts:[12,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='savedContinuousV295'){
     // 新版工作台已存连续无间隔定位（11 张连续 = 6 + 5 无间隔）
     const vers=['标准版','高级版'], sizes=[6,5];
     configs=[];
     let n=1;
     vers.forEach((ver,vi)=>{
      for(let i=0;i<sizes[vi];i++)configs.push({id:'sc_'+vi+'_'+i,number:n++,name:'配置'+(i+1),version:ver,versionIndex:vi,hasSku:true});
     });
     response={ok:true,status:'unique',productName:'连续11张主机',spu:'000123',versions:vers,versionCounts:sizes,counts:[11,0],configs,autoSkippedConfigIds:[],
      savedMap:{exists:true,start:4,counts:[11,0],layoutBands:[{count:11,gapAfter:0}],skippedConfigIds:[],manualBindings:[]}};
    }
    if(mode==='savedTripleV295'){
     // 新版工作台 3 版已存混合间隔定位（4 隔 1 张 + 5 无间隔 + 3 => [{4,1},{8,0}]）
     const vers=['基础版','高级版','豪华版'], sizes=[4,5,3];
     configs=[];
     let n=1;
     vers.forEach((ver,vi)=>{
      for(let i=0;i<sizes[vi];i++)configs.push({id:'st_'+vi+'_'+i,number:n++,name:'配置'+(i+1),version:ver,versionIndex:vi,hasSku:true});
     });
     response={ok:true,status:'unique',productName:'三版已存主机',spu:'000123',versions:vers,versionCounts:sizes,counts:[12,0],configs,autoSkippedConfigIds:[],
      savedMap:{exists:true,start:2,counts:[12,0],layoutBands:[{count:4,gapAfter:1},{count:8,gapAfter:0}],skippedConfigIds:[],manualBindings:[]}};
    }
    if(mode==='noUpgradeFallback'){
     configs=Array.from({length:20},(_,i)=>({id:'n'+i,number:i+1,name:'普通配置'+(i+1),versionIndex:0,hasSku:i===0}));
     response={ok:true,status:'unique',productName:'20套无升级包',spu:'000123',counts:[20,0],configs,savedMap:{exists:false}};
    }
    if(mode==='oneUpgradeFallback'){
     configs=[...Array.from({length:20},(_,i)=>({id:'u'+i,number:i+1,name:'普通配置'+(i+1),versionIndex:0,hasSku:i===0})),
      {id:'u20',number:21,name:'颜值升级包',versionIndex:0,hasSku:false}];
     response={ok:true,status:'unique',productName:'20套带1升级包',spu:'000123',counts:[20,0],configs,savedMap:{exists:false}};
    }
    if(mode==='tripleLink450'){
     // 事项 #450 夹具：route 与工作台 v.spu 同为 1234567890123456787，测试页面上市时间为旧值或为空均正常同步。
     const vers=['基础版','高级版','豪华版'], sizes=[4,5,3];
     configs=[];
     let n=1;
     vers.forEach((ver,vi)=>{
      for(let i=0;i<sizes[vi];i++){
       configs.push({id:'l450_'+vi+'_'+i,number:n++,name:'配置'+(i+1),version:ver,shortName:'配置'+(i+1)+' · '+ver,versionIndex:vi,hasSku:true});
      }
     });
     response={ok:true,status:'unique',productName:'链接核对三版主机',spu:'1234567890123456787',versions:vers,versionCounts:sizes,counts:[12,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='saved')response.savedMap={exists:true,counts:[19,0],start:2,skippedConfigIds:['c1','c20'],manualBindings:[{position:1,mode:'protect'}]};
    if(mode==='ambiguous'||mode==='unmatched')response.status=mode;
    if(mode==='spuMismatch')response.spu='999999';
    if(mode==='403err')response={ok:false,error:'当前账号无目标店铺写权限'};
    if(mode==='401')response={ok:false,error:'配对码失效或登录过期'};
    const status=mode==='403err'?403:(Number(mode)||200);
    const reply=()=>o.onload({status,responseText:JSON.stringify(response)});
    if(mode==='late')window.late=reply;else reply();
   };
  });
  await page.evaluate(script);
  const root=page.locator('#dd-detail-map-trial-020');
  const q=s=>root.locator('#'+s), sel=s=>root.locator(s), click=s=>q(s).click(), refresh=async value=>{await page.evaluate(v=>window.mode=v,value);await click('refresh');};
  const totalInput=()=>q('total-count');
  const totalValue=async ()=>Number(await totalInput().inputValue());
  await click('toggle');assert.equal(await page.evaluate(()=>calls),0);
  assert.equal(await q('sync-info').textContent(),'未同步 · 使用网页规格');
  assert.equal(await q('total-count').count(),1);
  assert.equal(await q('bands').count(),0);
  assert.equal(await q('pick').count(),0);
  assert.equal(await root.locator('button',{hasText:'框选图组'}).count(),0);
  const failureCases=[
   ['offline','未同步 · 连接工作台超时（请确认工作台已打开）'],
   ['neterr','未同步 · 无法连接本机工作台（请确认已打开且配对码有效）'],
   ['abort','未同步 · 无法连接本机工作台（请确认已打开且配对码有效）'],
   ['401','未同步 · 配对码失效或登录过期'],
   ['403err','未同步 · 当前账号无目标店铺写权限'],
   ['unmatched','未同步 · 工作台未找到该商品（请核对 SPU/店铺）'],
   ['ambiguous','未同步 · 工作台匹配到多条商品（请进工作台核对）']
  ];
  for(const [mode,expectedText] of failureCases){
   await refresh(mode);
   assert.equal(await totalValue(),20);
   assert.equal(await q('sync-info.good').count(),0);
   assert.equal(await q('sync-info').textContent(),expectedText);
  }
  // 事项 #450：页面上市时间与工作台 v.spu 不同时不再断开同步，保持 .good 仅附加温和提示。
  await refresh('spuMismatch');
  assert.equal(await q('sync-info.good').count(),1);
  assert.equal(await q('sync-info').textContent(),'已同步 · 合成样品 · 参与 20 套 · 上市时间不同（已按链接核对）');
  assert.equal(await totalValue(),20);
  // 手动编辑 #spu 仅刷新提示、绝不断开同步。
  await q('spu').fill('999999');
  assert.equal(await q('sync-info.good').count(),1);
  assert.equal(await q('sync-info').textContent(),'已同步 · 合成样品 · 参与 20 套');
  await q('spu').fill('000123');
  assert.equal(await q('sync-info.good').count(),1);
  assert.equal(await q('sync-info').textContent(),'已同步 · 合成样品 · 参与 20 套 · 上市时间不同（已按链接核对）');
  assert.equal(await page.evaluate(()=>window.lastLookupTimeout),6000);
  // 场景 0a（v0.3.7 回归）：已有 handSettings 时，4 种同步失败明示中文原因且保留手动配置；spuMismatch 保持 .good 同步。
  await refresh('ok');assert.equal(await totalValue(),20);
  await click('bind');await sel('#grid button:nth-child(14)').click();await q('choice').selectOption('config:c2');
  assert.equal(await q('bind-num').textContent(),'1');assert.equal(await q('skip-num').textContent(),'1');
  for(const [mode,expectedText] of [
   ['offline','未同步 · 连接工作台超时（请确认工作台已打开）'],
   ['403err','未同步 · 当前账号无目标店铺写权限'],
   ['unmatched','未同步 · 工作台未找到该商品（请核对 SPU/店铺）'],
   ['ambiguous','未同步 · 工作台匹配到多条商品（请进工作台核对）']
  ]){
   await refresh(mode);
   assert.equal(await q('sync-info.good').count(),0);
   assert.equal(await q('sync-info').textContent(),expectedText+' · 已保留手动设置');
   assert.equal(await totalValue(),20);
   assert.equal(await q('bind-num').textContent(),'1');
   assert.equal(await q('skip-num').textContent(),'1');
   assert.equal(await sel('#grid .custom').count(),1);
  }
  await refresh('spuMismatch');
  assert.equal(await q('sync-info.good').count(),1);
  assert.equal(await q('sync-info').textContent(),'已同步 · 合成样品 · 参与 20 套 · 上市时间不同（已按链接核对）');
  assert.equal(await totalValue(),20);
  assert.equal(await q('bind-num').textContent(),'1');
  assert.equal(await sel('#grid .custom').count(),1);
  await click('close');
  // 场景 0b（v0.3.7 + v0.3.8 回归）：乔思伯官方旗舰店绑定后自动 lookup 并通过「标间隔图」回传不区分版本的定位。
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='乔思伯官方旗舰店';
   document.querySelector('header').textContent='乔思伯官方旗舰店';
   window.mode='none';window.store={};window.calls=0;window.lookupShops=[];window.lastIngest=null;
   window.prompt=()=>'23456:'+'b'.repeat(64);
   window.confirm=msg=>{window.lastConfirm=msg;return true;};
  });
  await click('toggle');
  assert.equal(await q('shop').inputValue(),'乔思伯官方旗舰店');
  assert.equal(await q('sync-info').textContent(),'未同步 · 使用网页规格');
  assert.equal(await page.evaluate(()=>calls),0);
  await page.evaluate(()=>window.mode='ok');
  await click('change-pair');
  await q('sync-info.good').waitFor();
  assert.match(await page.evaluate(()=>window.lastConfirm),/可写店铺 乔思伯官方旗舰店/);
  assert.match(await page.evaluate(()=>window.lastConfirm),/v0\.3\.8/);
  assert.equal(await q('bound').textContent(),'已绑定 v0.2.95 · 乔思伯运营');
  assert.equal(await page.evaluate(()=>calls),1);
  assert.deepEqual(await page.evaluate(()=>window.lookupShops),['乔思伯官方旗舰店']);
  assert.match(await q('sync-info').textContent(),/已同步 · 乔思伯测试主机 · 参与 20 套/);
  assert.equal(await totalValue(),20);
  await sel('#grid button:first-child').click();
  // 在第 17 张标间隔图，使前 16 套 + 间隔 1 张 + 后 4 套 => layoutBands: [{count:16,gapAfter:1},{count:4,gapAfter:0}]。
  await click('gap-btn');
  await sel('#grid button:nth-child(17)').click();
  await click('gap-btn');
  assert.equal(await q('gap-num').textContent(),'1');
  await click('send');
  await page.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
  assert.match(await q('note').innerText(),/已保存 · 测试主机 · 乔思伯官方旗舰店 · 20 套 \/ 30 张 · 乔思伯运营 v0\.2\.95/);
  const jonsboIngest=await page.evaluate(()=>window.lastIngest);
  assert.equal(jonsboIngest.payload.shop,'乔思伯官方旗舰店');
  assert.equal(jonsboIngest.scriptVersion,'0.3.8');
  assert.deepEqual(jonsboIngest.payload.counts,[20,0]);
  assert.deepEqual(jonsboIngest.payload.layoutBands,[{count:16,gapAfter:1},{count:4,gapAfter:0}]);
  assert.ok(jonsboIngest.payload.detail.filter(x=>x.number!=null).every(x=>x.role==='v1'&&typeof x.configId==='string'));
  assert.ok(!jonsboIngest.payload.detail.some(x=>x.role==='v2'));
  // 场景 0c（v0.3.8 极简模式）：1 版商品只显示 1 个总张数框，无间隔直接回传。
  await click('close');await click('toggle');
  await page.evaluate(()=>{window.lastIngest=null;});
  await refresh('singleNamed');
  assert.equal(await q('total-count').count(),1);
  assert.equal(await totalValue(),12);
  assert.equal(await q('gap-summary').isHidden(),true);
  await sel('#grid button:nth-child(3)').click();
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const singleIngest=await page.evaluate(()=>window.lastIngest);
  assert.deepEqual(singleIngest.payload.counts,[12,0]);
  assert.deepEqual(singleIngest.payload.layoutBands,[{count:12,gapAfter:0}]);
  assert.ok(singleIngest.payload.detail.filter(x=>x.number!=null).every(x=>x.role==='v1'&&x.configId.startsWith('s')));
  // 场景 0d（v0.3.8 极简模式）：3 版商品（基础版/高级版/豪华版），标间隔图自动顺移、越界校验、取消前移、跳过联动与不区分版本回传。
  await click('close');await click('toggle');
  await page.evaluate(()=>{window.lastIngest=null;});
  await refresh('tripleV295');
  assert.equal(await q('total-count').count(),1);
  assert.equal(await totalValue(),12);
  await sel('#grid button:nth-child(3)').click();
  assert.equal(await sel('#grid .band-0').count(),12);
  assert.equal(await sel('#grid .gap').count(),0);
  // 点「标间隔图」跳过 #7 与 #13，验证自动顺移与悬浮标题真实版本名。
  await click('gap-btn');
  await sel('#grid button:nth-child(7)').click();
  await sel('#grid button:nth-child(13)').click();
  await click('gap-btn');
  assert.equal(await sel('#grid .band-0').count(),12);
  assert.equal(await sel('#grid .gap').count(),2);
  assert.equal(await q('gap-summary').textContent(),'含 2 张间隔图');
  assert.equal(await sel('#grid button:nth-child(8)').getAttribute('title'),'配置1 · 高级版');
  assert.equal(await sel('#grid button:nth-child(14)').getAttribute('title'),'配置1 · 豪华版');
  // 选第 18 张起并标 #22 与 #28 间隔（18+12+2-1=31 > 30）触发越界；取消 #28 后（30 <= 30）立即恢复合法！
  await sel('#grid button:nth-child(18)').click();
  await click('gap-btn');
  await sel('#grid button:nth-child(22)').click();
  await sel('#grid button:nth-child(28)').click();
  assert.match(await q('note').innerText(),/越界/);
  await sel('#grid button:nth-child(28)').click();
  await click('gap-btn');
  assert.equal(await sel('#grid .gap').count(),1);
  assert.ok(!(await q('note').innerText()).includes('越界'));
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const tripleIngest=await page.evaluate(()=>window.lastIngest);
  assert.deepEqual(tripleIngest.payload.counts,[12,0]);
  assert.deepEqual(tripleIngest.payload.layoutBands,[{count:4,gapAfter:1},{count:8,gapAfter:0}]);
  const tripleMapped=tripleIngest.payload.detail.filter(x=>x.number!=null);
  assert.equal(tripleMapped.length,12);
  assert.deepEqual(tripleMapped.map(x=>x.number),[1,2,3,4,5,6,7,8,9,10,11,12]);
  assert.ok(tripleMapped.every(x=>x.role==='v1'&&typeof x.configId==='string'));
  assert.ok(!tripleIngest.payload.detail.some(x=>x.role==='v2'));
  // 点「清除间隔」-> layoutBands 合并为 [{ count: 12, gapAfter: 0 }]。
  await page.evaluate(()=>{window.lastIngest=null;});
  await click('clear-gaps');
  assert.equal(await sel('#grid .gap').count(),0);
  assert.equal(await q('gap-num').textContent(),'0');
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  assert.deepEqual(await page.evaluate(()=>window.lastIngest.payload.layoutBands),[{count:12,gapAfter:0}]);
  // 标 1 张间隔图后再跳过「高级版」1 项与整版，确认总张数同步更新且保留有效间隔。
  await sel('#grid button:nth-child(22) .gap-pin').click();
  await click('skip');
  await sel('.skip-group[data-version-index="1"] .skip-item').first().click();
  assert.equal(await totalValue(),11);
  await sel('.skip-group[data-version-index="1"] .skip-gbtn').click();
  assert.equal(await totalValue(),7);
  await click('done');
  await page.evaluate(()=>{window.lastIngest=null;});
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const tripleSkipIngest=await page.evaluate(()=>window.lastIngest);
  assert.deepEqual(tripleSkipIngest.payload.counts,[7,0]);
  assert.deepEqual(tripleSkipIngest.payload.layoutBands,[{count:4,gapAfter:1},{count:3,gapAfter:0}]);
  // 场景 0e（v0.3.8 极简模式）：4 版商品（含超长版本名 + 防 XSS 字符）渲染、角标标间隔、明暗对比度与溢出核验。
  await click('close');await click('toggle');
  await page.evaluate(()=>{window.lastIngest=null;});
  await refresh('quadV295');
  assert.equal(await totalValue(),12);
  await click('skip');
  assert.deepEqual(await sel('.skip-gtitle').allInnerTexts(),['青春入门版（3 套）','标准主力版（4 套）','高级水冷进阶超长版本名称测试（3 套）','豪华旗舰<img src=x onerror=alert(1)>版（2 套）']);
  assert.equal(await sel('#options img').count(),0);
  await click('done');
  await sel('#grid button:nth-child(2)').click();
  await sel('#grid button:nth-child(5) .gap-pin').click();
  await sel('#grid button:nth-child(10) .gap-pin').click();
  await sel('#grid button:nth-child(14) .gap-pin').click();
  assert.equal(await sel('#grid .band-0').count(),12);
  assert.equal(await sel('#grid .gap').count(),3);
  for(const colorScheme of ['light','dark']){
   await page.emulateMedia({colorScheme});
   const quadAudit=await q('grid').evaluate(grid=>{
    const root=grid.getRootNode(),luma=color=>color.match(/\d+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const ratios=Object.fromEntries(['.band-0','.gap','.cnt-label','#total-count','.cnt-unit','#gap-summary','#clear-gaps','#gap-btn','#gap-num','.gap-pin:not(.is-gap)','.gap-pin.is-gap'].map(s=>{
     const el=root.querySelector(s),fg=luma(getComputedStyle(el).color);let bg=el;
     while(getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
     const back=luma(getComputedStyle(bg).backgroundColor);
     return [s,+((Math.max(fg,back)+.05)/(Math.min(fg,back)+.05)).toFixed(2)];
    }));
    const main=root.querySelector('main');
    return {overflow:main.scrollWidth>main.clientWidth,ratios};
   });
   assert.equal(quadAudit.overflow,false,'minimal panel must not overflow under '+colorScheme);
   assert.ok(Math.min(...Object.values(quadAudit.ratios))>=4.5,'minimal contrast < 4.5: '+JSON.stringify(quadAudit.ratios));
  }
  await page.emulateMedia({colorScheme:'light'});
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const quadIngest=await page.evaluate(()=>window.lastIngest);
  assert.deepEqual(quadIngest.payload.counts,[12,0]);
  assert.deepEqual(quadIngest.payload.layoutBands,[{count:3,gapAfter:1},{count:4,gapAfter:1},{count:3,gapAfter:1},{count:2,gapAfter:0}]);
  assert.ok(quadIngest.payload.detail.filter(x=>x.number!=null).every(x=>x.role==='v1'&&typeof x.configId==='string'));
  assert.ok(!quadIngest.payload.detail.some(x=>x.role==='v2'));
  // 场景 0f（v0.3.8 极简模式）：已存连续 11 张（无间隔）与 3 版带间隔定位从 savedMap.layoutBands 精确还原。
  await click('close');await click('toggle');
  await refresh('savedContinuousV295');
  assert.equal(await totalValue(),11);
  assert.equal(await q('gap-num').textContent(),'0');
  assert.equal(await sel('#grid .gap').count(),0);
  assert.equal(await sel('#grid .band-0').count(),11);
  await page.evaluate(()=>{window.lastIngest=null;});
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  assert.deepEqual(await page.evaluate(()=>window.lastIngest.payload.counts),[11,0]);
  assert.deepEqual(await page.evaluate(()=>window.lastIngest.payload.layoutBands),[{count:11,gapAfter:0}]);
  await click('close');
  await page.evaluate(()=>window.mode='savedTripleV295');
  await click('toggle');
  await q('sync-info.good').waitFor();
  assert.equal(await totalValue(),12);
  assert.equal(await q('gap-num').textContent(),'1');
  assert.equal(await q('gap-summary').textContent(),'含 1 张间隔图');
  assert.equal(await sel('#grid .gap').count(),1);
  assert.equal(await sel('#grid button:nth-child(6) .cap').textContent(),'6 · 间隔');
  await page.evaluate(()=>{window.lastIngest=null;});
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  assert.deepEqual(await page.evaluate(()=>window.lastIngest.payload.layoutBands),[{count:4,gapAfter:1},{count:8,gapAfter:0}]);
  // 还原页面店名继续后续场景（含旧版工作台 v0.2.94 双向兼容与既有全量回归）。
  await click('close');
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='演示店';
   document.querySelector('header').textContent='演示店';
   window.store={};window.mode='ok';
  });
  await click('toggle');
  // 场景 0（v0.3.5 + v0.3.8）：旧版工作台顺序双版「进阶版」/「进阶版32G+1T」无 versionCounts 自动推导真实版本名、
  // 分组跳过、一键跳过/恢复整版、无版本前缀摘要与手工绑定 role:'v1'。
  await refresh('dualGrouped');
  assert.equal(await totalValue(),20);
  await click('skip');
  const gTitles=await sel('.skip-gtitle').allInnerTexts();
  assert.deepEqual(gTitles,['进阶版（10 套）','进阶版32G+1T（10 套）']);
  const firstSkipItem=await sel('.skip-group[data-version-index="1"] .skip-item').first().innerText();
  assert.equal(firstSkipItem,'配置1：12490F | 无卡 进阶版32G+1T');
  assert.ok(!firstSkipItem.includes('配置 11'));
  // 一键跳过二版整版 -> 总张数 10，按钮切为「恢复整版」；再点恢复整版 -> 回到 20。
  const g2Btn=sel('.skip-group[data-version-index="1"] .skip-gbtn');
  assert.equal(await g2Btn.textContent(),'跳过整版');
  await g2Btn.click();
  assert.equal(await totalValue(),10);assert.equal(await q('skip-num').textContent(),'10');
  assert.equal(await g2Btn.textContent(),'恢复整版');
  await g2Btn.click();
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'0');
  assert.equal(await g2Btn.textContent(),'跳过整版');
  // 选首图 #9 并标 #19 为间隔图，验证双版同名缩略图底标紧凑且 title 为完整 shortName。
  await sel('#grid button:nth-child(9)').click();
  await sel('#grid button:nth-child(19) .gap-pin').click();
  assert.equal(await sel('#grid button:nth-child(9) .cap').textContent(),'9 · 配置1·进阶版');
  assert.equal(await sel('#grid button:nth-child(9)').getAttribute('title'),'配置1：12490F | 无卡 进阶版');
  assert.equal(await sel('#grid button:nth-child(20) .cap').textContent(),'20 · 配置1·进阶版32G+1T');
  assert.equal(await sel('#grid button:nth-child(20)').getAttribute('title'),'配置1：12490F | 无卡 进阶版32G+1T');
  // 手工绑定 <optgroup> 分组与完整简称（绝无「配置 11 ·」假序号），摘要不硬写「一版/二版」。
  await click('bind');
  await sel('#grid button:nth-child(14)').click();
  const optGroups=await sel('#choice optgroup').evaluateAll(els=>els.map(e=>e.label));
  assert.deepEqual(optGroups,['进阶版（10 套）','进阶版32G+1T（10 套）']);
  const optTexts=await sel('#choice option').allTextContents();
  assert.ok(optTexts.includes('配置1：12490F | 无卡 进阶版'));
  assert.ok(optTexts.includes('配置1：12490F | 无卡 进阶版32G+1T'));
  assert.ok(optTexts.every(t=>!/^配置\s*1[1-9]\s*·/.test(t)));
  await q('choice').selectOption('config:v2_0');
  assert.match(await q('chg-list').innerText(),/#14 → 配置1：12490F \| 无卡 进阶版32G\+1T/);
  await click('preview');
  const dualSum=await q('summary').innerText();
  assert.match(dualSum,/第 14 张 → 配置1：12490F \| 无卡 进阶版32G\+1T（手工）/);
  assert.ok(!/第 \d+ 张 → (一版|二版)/.test(dualSum));
  // 校验手工绑定回传载荷中 v2 配置同样写 role:'v1'（保存不区分版本）。
  await click('close');
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='英特尔官方旗舰店';
   document.querySelector('header').textContent='英特尔官方旗舰店';
  });
  await click('toggle');
  await refresh('dualGrouped');
  await sel('#grid button:nth-child(9)').click();
  await click('bind');await sel('#grid button:nth-child(14)').click();await q('choice').selectOption('config:v2_0');
  await page.evaluate(()=>{window.lastIngest=null;});
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const manualIngest=await page.evaluate(()=>window.lastIngest);
  const slot14=manualIngest.payload.detail[13];
  assert.equal(slot14.role,'v1');
  assert.equal(slot14.configId,'v2_0');
  assert.equal(slot14.manualBinding,'config');
  assert.ok(!manualIngest.payload.detail.some(x=>x.role==='v2'));
  await click('close');
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='演示店';
   document.querySelector('header').textContent='演示店';
  });
  // 场景 1：20 套中 19 套无 SKU 普通配置 + 0 套升级包，点「跳过无 SKU 升级包」绝不误跳这 19 套。
  await page.evaluate(()=>window.mode='twenty');await click('toggle');
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'0');
  await click('skip');
  assert.equal(await q('empty').textContent(),'跳过无 SKU 升级包');
  assert.match(await q('skip-tip').innerText(),/固定保护/);
  await click('empty');
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'0');
  assert.match(await q('note').innerText(),/没有无 SKU 升级包/);
  // 勾选跳过「配置 1」后，#9 必须显示「9 · 配置2」，#27 显示「27 · 配置20」，预览摘要同步输出真实配置号。
  await sel('.skip-item').first().click();
  assert.equal(await totalValue(),19);assert.equal(await q('skip-num').textContent(),'1');
  assert.equal(await sel('.skip-item').first().evaluate(e=>e.classList.contains('skip-off')),true);
  assert.match(await sel('.skip-item').first().innerText(),/已跳过/);
  await sel('#grid button:nth-child(9)').click();
  assert.equal(await sel('#grid button:nth-child(9) .cap').textContent(),'9 · 配置2');
  assert.equal(await sel('#grid button:nth-child(27) .cap').textContent(),'27 · 配置20');
  assert.equal(await sel('#grid button:nth-child(28) .cap').textContent(),'28 · 原图');
  await click('preview');
  const sumText=await q('summary').innerText();
  assert.match(sumText,/第 9 张 → 配置2/);
  assert.match(sumText,/第 27 张 → 配置20/);
  assert.ok(!sumText.includes('第 9 张 → 配置1'));
  // 勾选跳过「配置 1..配置 19」仅剩「配置 20」时，#9 必须显示「9 · 配置20」。
  for(let i=1;i<19;i++)await sel('.skip-item').nth(i).click();
  assert.equal(await totalValue(),1);
  assert.equal(await sel('#grid button:nth-child(9) .cap').textContent(),'9 · 配置20');
  assert.equal(await sel('#grid button:nth-child(10) .cap').textContent(),'10 · 原图');
  await click('done');
  // 场景 2：无 autoSkippedConfigIds 字段时，前端兜底只跳过无 SKU 升级包，绝不跳过 19 套普通配置。
  await click('close');await page.evaluate(()=>window.mode='noUpgradeFallback');await click('toggle');
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'0');
  await click('skip');await click('empty');
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'0');
  assert.match(await q('note').innerText(),/没有无 SKU 升级包/);
  await click('close');await page.evaluate(()=>window.mode='oneUpgradeFallback');await click('toggle');
  assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'1');
  await click('skip');await click('clear');assert.equal(await totalValue(),21);
  await click('empty');assert.equal(await totalValue(),20);assert.equal(await q('skip-num').textContent(),'1');
  await click('close');await page.evaluate(()=>window.mode='ok');await click('toggle');
  assert.equal(await totalValue(),20);
  await click('skip');await click('clear');assert.equal(await totalValue(),21);await click('empty');await click('done');
  assert.equal(await totalValue(),20);
  // 未选首图（start === 0）时，手工绑定与固定保护也必须实时高亮并展示在已改动清单。
  await click('bind');
  assert.equal(await q('changes').isVisible(),true);
  assert.match(await q('chg-empty').innerText(),/暂未改动/);
  await sel('#grid button:nth-child(14)').click();await q('choice').selectOption('config:c2');
  assert.equal(await sel('#grid .custom').count(),1);
  assert.match(await sel('#grid button:nth-child(14)').innerText(),/#14 样品2/);
  assert.equal(await sel('#grid button:nth-child(14) .tag').innerText(),'已改');
  assert.equal(await q('chg-empty').isVisible(),false);
  assert.equal(await q('bind-num').textContent(),'1');
  assert.match(await q('chg-title').innerText(),/1 项/);
  assert.match(await q('chg-list').innerText(),/#14 → 样品2/);
  await sel('#grid button:nth-child(20)').click();await q('choice').selectOption('protect');
  assert.equal(await sel('#grid .fixed').count(),1);
  assert.match(await sel('#grid button:nth-child(20)').innerText(),/#20 固定保护/);
  assert.equal(await sel('#grid button:nth-child(20) .tag').innerText(),'保护');
  assert.equal(await q('bind-num').textContent(),'2');
  assert.match(await q('chg-title').innerText(),/2 项/);
  // 验证重复绑定提示与转绑去重。
  await sel('#grid button:nth-child(18)').click();
  assert.match(await sel('#choice option[value="config:c2"]').textContent(),/已绑 #14/);
  await q('choice').selectOption('config:c2');
  assert.match(await q('note').innerText(),/已从 #14 改绑到 #18/);
  assert.equal(await sel('#grid button:nth-child(14)').evaluate(e=>e.classList.contains('custom')),false);
  assert.equal(await sel('#grid button:nth-child(18)').evaluate(e=>e.classList.contains('custom')),true);
  assert.equal(await q('bind-num').textContent(),'2');
  await sel('#grid button:nth-child(14)').click();await q('choice').selectOption('config:c2');
  // 点击清单项平滑滚回定位并切编辑框到对应图号。
  await q('grid').evaluate(g=>{g.scrollTop=0;});
  await sel('.chip[data-pos="14"] .chip-go').click();
  assert.equal(await q('slot').textContent(),'第 14 张');
  await page.waitForTimeout(250);
  const visible14=await q('grid').evaluate(g=>{const b=g.children[13].getBoundingClientRect(),r=g.getBoundingClientRect();return b.bottom>r.top&&b.top<r.bottom;});
  assert.equal(visible14,true);
  await sel('.chip[data-pos="20"] .chip-go').click();
  assert.equal(await q('slot').textContent(),'第 20 张');
  await page.waitForTimeout(250);
  const visible20=await q('grid').evaluate(g=>{const b=g.children[19].getBoundingClientRect(),r=g.getBoundingClientRect();return b.bottom>r.top&&b.top<r.bottom;});
  assert.equal(visible20,true);
  // 退出手工绑定编辑态后，已改图依然保持高亮，已改动清单保持可见；点击 × 即时撤销。
  await click('bind');
  assert.equal(await sel('#grid .custom').count(),1);assert.equal(await sel('#grid .fixed').count(),1);
  assert.equal(await q('changes').isVisible(),true);
  await sel('.chip[data-pos="20"] .chip-del').click();
  assert.equal(await sel('#grid .fixed').count(),0);assert.equal(await q('bind-num').textContent(),'1');
  await click('clear-binds');
  assert.equal(await sel('#grid .custom').count(),0);assert.equal(await q('bind-num').textContent(),'0');
  assert.equal(await q('changes').isVisible(),false);
  // 选定首图、标间隔图后再设手工/固定并做明暗模式纯白底与对比度全量核验。
  await sel('#grid button:first-child').click();
  await sel('#grid button:nth-child(6) .gap-pin').click();
  await click('bind');
  for(const [i,value] of [[1,'protect'],[2,'config:c0']]){
   await sel('#grid button:nth-child('+i+')').click();await q('choice').selectOption(value);
  }
  assert.equal(await sel('#grid .fixed').count(),1);assert.equal(await sel('#grid .custom').count(),1);
  assert.equal(await sel('#grid .gap').count(),1);
  await click('skip');
  for(const colorScheme of ['light','dark']){
   await page.emulateMedia({colorScheme});
   const audit=await q('grid').evaluate(grid=>{
    const root=grid.getRootNode(),luma=color=>color.match(/\d+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const bgOf=s=>getComputedStyle(root.querySelector(s)).backgroundColor;
    const ratios=Object.fromEntries(['.fixed','.custom','.fixed .tag','.custom .tag','.band-0','.gap','.cnt-label','#total-count','.cnt-unit','#gap-summary','#clear-gaps','#sync-info','#note','#skip','#gap-btn','#bind','#skip-num','#gap-num','#bind-num','#preview','#save','#export','#send','#shop','#spu','summary','small','#refresh','#empty','#clear','#done','#skip-tip','.skip-gtitle','.skip-gbtn','#options .skip-item:not(.skip-off)','#options .skip-item.skip-off','.skip-tag','#chg-title','#clear-binds','.chip-custom .chip-go','.chip-custom .chip-del','.chip-fixed .chip-go','.chip-fixed .chip-del','#slot','#choice','#auto','#close-ed','#ed-hint'].map(s=>{
     const el=root.querySelector(s),fg=luma(getComputedStyle(el).color);let bg=el;
     while(getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
     const back=luma(getComputedStyle(bg).backgroundColor);
     return [s,+((Math.max(fg,back)+.05)/(Math.min(fg,back)+.05)).toFixed(2)];
    }));
    const main=root.querySelector('main');
    const whites=Object.fromEntries(['main','#toggle','header','footer','#shop','#spu','#total-count','#clear-gaps','#refresh','#scan','#restore','#side','#close','#send','#choice','#urls','#clear','#auto','#close-ed','#clear-binds','.skip-group','#options .skip-item:not(.skip-off)'].map(s=>[s,bgOf(s)]));
    const surfaces=Object.fromEntries([['#count-bar','rgb(247, 249, 252)'],['#changes','rgb(248, 250, 255)'],['#skips','rgb(247, 249, 252)'],['#editor','rgb(250, 248, 255)'],['#review','rgb(242, 246, 252)']].map(([s,expected])=>[s,{actual:bgOf(s),expected}]));
    return {colorScheme:getComputedStyle(root.host).colorScheme,overflow:main.scrollWidth>main.clientWidth,whites,surfaces,ratios};
   });
   console.log(channel,colorScheme,JSON.stringify(audit.ratios));
   assert.equal(audit.colorScheme,'light');
   assert.equal(audit.overflow,false);
   for(const [selName,bg] of Object.entries(audit.whites))assert.equal(bg,'rgb(255, 255, 255)',selName+' must stay pure white under '+colorScheme);
   for(const [selName,{actual,expected}] of Object.entries(audit.surfaces))assert.equal(actual,expected,selName+' must stay light surface under '+colorScheme);
   assert.ok(Math.min(...Object.values(audit.ratios))>=4.5);
  }
  await click('done');
  await click('bind');await sel('#grid button:first-child').click();await click('auto');assert.equal(await sel('#grid .fixed').count(),0);
  await totalInput().fill('15');await refresh('ok');await click('scan');assert.equal(await totalValue(),15);
  // 旧版工作台已存连续记录（savedMap.counts = [19, 0]，无 layoutBands）自动还原为 19 张无间隔。
  await click('close');await page.evaluate(()=>window.mode='saved');await click('toggle');
  assert.equal(await totalValue(),19);
  assert.equal(await q('gap-num').textContent(),'0');
  assert.equal(await sel('#grid .gap').count(),0);
  assert.equal(await sel('#grid .fixed').count(),1);
  await refresh('late');await page.evaluate(()=>{history.pushState({},'','?product_id=777');late();});
  await q('toggle').waitFor();assert.equal(await q('bind-num').textContent(),'0');assert.equal(await q('sync-info.good').count(),0);
  // 场景 3（事项 #450）：route = 1234567890123456787、工作台 v.spu = 1234567890123456787，
  // 页面「上市时间」分别为旧值 1234567890123456788 或为空，均须正常同步（.good）、展示总张数、正常预览并回传工作台。
  await page.evaluate(()=>{
   const routeId='1234567890123456787';
   history.pushState({},'','?product_id='+routeId);
   document.querySelector('header').dataset.shopName='英特尔官方旗舰店';
   document.querySelector('header').textContent='英特尔官方旗舰店';
   document.querySelector('[id^=skuValue]').__reactFiber$demo.memoizedState.memoizedState[1][1].originData.product_id=routeId;
   document.querySelector('[attr-field-id="上市时间"] input').value='1234567890123456788';
   window.expectedSpu='1234567890123456788';
   window.mode='tripleLink450';
   window.lastIngest=null;
  });
  await click('toggle');
  await q('sync-info.good').waitFor();
  assert.equal(await q('spu').getAttribute('placeholder'),'上市时间（仅供参考，按链接 ID 核对）');
  assert.equal(await q('sync-info').textContent(),'已同步 · 链接核对三版主机 · 参与 12 套 · 网页 20 套，请核对 · 上市时间不同（已按链接核对）');
  assert.equal(await sel('#sync-info img').count(),0);
  assert.equal(await q('total-count').count(),1);
  assert.equal(await totalValue(),12);
  await sel('#grid button:nth-child(3)').click();
  await click('preview');
  const sum450Diff=await q('summary').innerText();
  assert.match(sum450Diff,/英特尔官方旗舰店 · 链接商品 ID 1234567890123456787/);
  assert.match(sum450Diff,/上市时间（参考）：1234567890123456788（与工作台不同，已按链接核对）/);
  assert.ok(!(await q('note').innerText()).includes('SPU 缺失'));
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const ingest450Diff=await page.evaluate(()=>window.lastIngest);
  assert.equal(ingest450Diff.payload.productId,'1234567890123456787');
  assert.equal(ingest450Diff.payload.spu,'1234567890123456788');
  assert.equal(ingest450Diff.payload.detected.spu,'1234567890123456788');
  assert.deepEqual(ingest450Diff.payload.counts,[12,0]);
  // 同一商品页面「上市时间」为空时同样正常同步（.good）、不掉同步、不误报 SPU 缺失，可正常预览并回传。
  await click('close');
  await page.evaluate(()=>{
   document.querySelector('[attr-field-id="上市时间"] input').value='';
   window.expectedSpu='';
   window.lastIngest=null;
  });
  await click('toggle');
  await q('sync-info.good').waitFor();
  assert.equal(await q('spu').inputValue(),'');
  assert.equal(await q('sync-info').textContent(),'已同步 · 链接核对三版主机 · 参与 12 套 · 网页 20 套，请核对');
  assert.equal(await totalValue(),12);
  await sel('#grid button:nth-child(3)').click();
  await click('preview');
  const sum450Empty=await q('summary').innerText();
  assert.match(sum450Empty,/英特尔官方旗舰店 · 链接商品 ID 1234567890123456787/);
  assert.match(sum450Empty,/上市时间（参考）：为空（按链接核对）/);
  assert.ok(!(await q('note').innerText()).includes('SPU 缺失'));
  await click('send');
  await page.waitForFunction(()=>!!window.lastIngest);
  const ingest450Empty=await page.evaluate(()=>window.lastIngest);
  assert.equal(ingest450Empty.payload.productId,'1234567890123456787');
  assert.equal(ingest450Empty.payload.spu,'');
  assert.equal(ingest450Empty.payload.detected.spu,'');
  assert.deepEqual(ingest450Empty.payload.counts,[12,0]);
  // 场景 4（P0 穿插版本 + 最极简标间隔回归 · A冲榜新）：同时验证有 versionRuns 与无 versionRuns 两种路径。
  for(const runMode of ['aChongbangRuns','aChongbangAuto']){
   await click('close');
   await page.evaluate(m=>{window.mode=m;window.lastIngest=null;},runMode);
   await click('toggle');
   await q('sync-info.good').waitFor();
   assert.equal(await q('total-count').count(),1);
   assert.equal(await totalValue(),23);
   assert.equal(await q('gap-num').textContent(),'0');
   // 跳过面板与手工绑定下拉均按工作台原顺序展示，绝不把配置9抽到底部。
   await click('skip');
   assert.deepEqual(await sel('.skip-gtitle').allInnerTexts(),['标准版（8 套）','标准版主播推荐（1 套）','标准版（13 套）','进阶版主播推荐（1 套）']);
   assert.equal(await sel('.skip-item').nth(8).innerText(),'配置9 · 标准版主播推荐');
   assert.equal(await sel('.skip-item').nth(9).innerText(),'配置10 · 标准版');
   assert.equal(await sel('.skip-item').nth(22).innerText(),'配置23 · 进阶版主播推荐');
   await click('done');
   // 选首图 #3：#11 精准映射配置9（标准版主播推荐），#12 映射配置10（标准版），#25 映射配置23（进阶版主播推荐）。
   await sel('#grid button:nth-child(3)').click();
   assert.equal(await sel('#grid .gap').count(),0);
   assert.equal(await sel('#grid button:nth-child(11)').getAttribute('title'),'配置9 · 标准版主播推荐');
   assert.equal(await sel('#grid button:nth-child(11) .cap').textContent(),'11 · 配置9');
   assert.equal(await sel('#grid button:nth-child(12)').getAttribute('title'),'配置10 · 标准版');
   assert.equal(await sel('#grid button:nth-child(12) .cap').textContent(),'12 · 配置10');
   assert.equal(await sel('#grid button:nth-child(25)').getAttribute('title'),'配置23 · 进阶版主播推荐');
   assert.equal(await sel('#grid button:nth-child(25) .cap').textContent(),'25 · 配置23');
   await click('bind');
   await sel('#grid button:nth-child(11)').click();
   assert.deepEqual(await sel('#choice optgroup').evaluateAll(els=>els.map(e=>e.label)),['标准版（8 套）','标准版主播推荐（1 套）','标准版（13 套）','进阶版主播推荐（1 套）']);
   await click('bind');
   await click('preview');
   const aSum=await q('summary').innerText();
   assert.match(aSum,/第 11 张 → 配置9 · 标准版主播推荐/);
   assert.match(aSum,/第 12 张 → 配置10 · 标准版/);
   assert.match(aSum,/第 25 张 → 配置23 · 进阶版主播推荐/);
   await click('send');
   await page.waitForFunction(()=>!!window.lastIngest);
   const aIngest=await page.evaluate(()=>window.lastIngest);
   assert.deepEqual(aIngest.payload.counts,[23,0]);
   assert.deepEqual(aIngest.payload.layoutBands,[{count:23,gapAfter:0}]);
   assert.equal(aIngest.payload.detail[10].configId,'a_9');
   assert.equal(aIngest.payload.detail[10].number,9);
   assert.equal(aIngest.payload.detail[11].configId,'a_10');
   assert.equal(aIngest.payload.detail[11].number,10);
   assert.equal(aIngest.payload.detail[24].configId,'a_23');
   assert.equal(aIngest.payload.detail[24].number,23);
   // 点「标间隔图」跳过 #25，验证 #25 变黄色间隔原图、配置23 自动顺移到 #26，生成 [{22,1},{1,0}]；再点 #25 取消自动移回！
   await click('gap-btn');
   await sel('#grid button:nth-child(25)').click();
   assert.equal(await sel('#grid .gap').count(),1);
   assert.equal(await q('gap-summary').textContent(),'含 1 张间隔图');
   assert.equal(await sel('#grid button:nth-child(25) .cap').textContent(),'25 · 间隔');
   assert.equal(await sel('#grid button:nth-child(26)').getAttribute('title'),'配置23 · 进阶版主播推荐');
   await page.evaluate(()=>{window.lastIngest=null;});
   await click('send');
   await page.waitForFunction(()=>!!window.lastIngest);
   const aGapIngest=await page.evaluate(()=>window.lastIngest);
   assert.deepEqual(aGapIngest.payload.layoutBands,[{count:22,gapAfter:1},{count:1,gapAfter:0}]);
   assert.equal(aGapIngest.payload.detail[24].role,'gap');
   assert.equal(aGapIngest.payload.detail[25].configId,'a_23');
   assert.equal(aGapIngest.payload.detail[25].number,23);
   await sel('#grid button:nth-child(25)').click();
   await click('gap-btn');
   assert.equal(await sel('#grid .gap').count(),0);
   assert.equal(await sel('#grid button:nth-child(25)').getAttribute('title'),'配置23 · 进阶版主播推荐');
  }
  assert.ok(!await page.evaluate(()=>window.invalid));assert.deepEqual(errors,[]);
  console.log(channel,'PASS');
 }finally{await browser.close();}
}
(async()=>{for(const channel of ['chrome','msedge'])await run(channel);})();
