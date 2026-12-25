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
   window.calls=0;window.mode='none';window.store={};window.lastLookupTimeout=0;window.lastConfirm='';window.lastIngest=null;window.lookupShops=[];
   window.GM_getValue=(k,d)=>k in store?store[k]:(mode==='none'?d:JSON.stringify({uid:'demo',version:'0.2.90',code:'23456:'+('1'.repeat(64))}));
   window.GM_setValue=(k,v)=>{store[k]=v;};
   window.GM_xmlhttpRequest=o=>{
    if(o.url.includes('/bridge/handshake/')){
     const hs={ok:true,protocolVersion:2,workbench:{appVersion:'0.2.94'},account:{uid:'u_jonsbo',displayName:'乔思伯运营',writableShops:['jonsbo']},acceptedSchemas:['doudian.detail-map.v1'],minScriptVersions:{'doudian.detail-map':'0.3.7'}};
     return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify(hs)}),0);
    }
    if(o.url.includes('/bridge/ingest/')){
     const body=JSON.parse(o.data);
     window.lastIngest=body;
     const res={ok:true,status:'saved',matchedProductName:'乔思伯测试主机',shopName:body.payload.shop,configCount:16,imageCount:body.payload.detail.length,accountDisplayName:'乔思伯运营',workbenchVersion:'0.2.94'};
     return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify(res)}),0);
    }
    calls++;
    window.lastLookupTimeout=o.timeout;
    const reqBody=JSON.parse(o.data);
    window.lookupShops.push(reqBody.payload.shop);
    if(o.timeout!==6000||!o.url.endsWith('/bridge/lookup')||reqBody.payload.spu!=='000123'||reqBody.scriptVersion!=='0.3.7')window.invalid=true;
    if(mode==='offline')return o.ontimeout();
    if(mode==='neterr')return o.onerror();
    if(mode==='abort')return o.onabort();
    let configs=Array.from({length:21},(_,i)=>({id:'c'+i,number:i+1,name:i===20?'颜值升级包':'样品'+i,versionIndex:i<16?0:1,hasSku:i!==20}));
    let response={ok:true,status:'unique',productName:reqBody.payload.shop==='乔思伯官方旗舰店'?'乔思伯测试主机':'合成样品',spu:'000123',counts:[16,4],configs,autoSkippedConfigIds:['c20'],savedMap:{exists:false}};
    if(mode==='twenty'){
     configs=Array.from({length:20},(_,i)=>({id:'t'+i,number:i+1,name:'配置'+(i+1),versionIndex:0,hasSku:i===0}));
     response={ok:true,status:'unique',productName:'20套普通主机',spu:'000123',counts:[20,0],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
    }
    if(mode==='dualGrouped'){
     // 交替双版夹具：进阶版（10 套）与 进阶版32G+1T（10 套）
     const hw=['12490F | 无卡','12600KF | 无卡','13400F | 无卡','13600KF | 无卡','14400F | 无卡','14600KF | 无卡','7500F | 无卡','7700 | 无卡','9600X | 无卡','9700X | 无卡'];
     configs=Array.from({length:10},(_,i)=>[
      {id:'v1_'+i,number:i+1,name:'配置'+(i+1),version:'进阶版',hardwareSummary:hw[i],shortName:'配置'+(i+1)+'：'+hw[i]+' 进阶版',versionIndex:0,workspaceOrder:i*2+1,hasSku:true},
      {id:'v2_'+i,number:i+11,name:'配置'+(i+1),version:'进阶版32G+1T',hardwareSummary:hw[i],shortName:'配置'+(i+1)+'：'+hw[i]+' 进阶版32G+1T',versionIndex:1,workspaceOrder:i*2+2,hasSku:true}
     ]).flat();
     response={ok:true,status:'unique',productName:'Z20双版主机',spu:'000123',counts:[10,10],configs,autoSkippedConfigIds:[],savedMap:{exists:false}};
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
  const q=s=>page.locator('#'+s),click=s=>q(s).click(),refresh=async value=>{await page.evaluate(v=>window.mode=v,value);await click('refresh');};
  const counts=async()=>[Number(await q('a').inputValue()),Number(await q('b').inputValue())];
  await click('toggle');assert.equal(await page.evaluate(()=>calls),0);
  assert.equal(await q('sync-info').textContent(),'未同步 · 使用网页规格');
  assert.equal(await q('pick').count(),0);
  assert.equal(await page.locator('#dd-detail-map-trial-020 button',{hasText:'框选图组'}).count(),0);
  const failureCases=[
   ['offline','未同步 · 连接工作台超时（请确认工作台已打开）'],
   ['neterr','未同步 · 无法连接本机工作台（请确认已打开且配对码有效）'],
   ['abort','未同步 · 无法连接本机工作台（请确认已打开且配对码有效）'],
   ['401','未同步 · 配对码失效或登录过期'],
   ['403err','未同步 · 当前账号无目标店铺写权限'],
   ['unmatched','未同步 · 工作台未找到该商品（请核对 SPU/店铺）'],
   ['ambiguous','未同步 · 工作台匹配到多条商品（请进工作台核对）'],
   ['spuMismatch','未同步 · 页面 SPU 与工作台不一致']
  ];
  for(const [mode,expectedText] of failureCases){
   await refresh(mode);
   assert.deepEqual(await counts(),[20,0]);
   assert.equal(await q('sync-info.good').count(),0);
   assert.equal(await q('sync-info').textContent(),expectedText);
  }
  assert.equal(await page.evaluate(()=>window.lastLookupTimeout),6000);
  // 场景 0a（v0.3.7）：已有 handSettings 时，5 种同步失败均明示中文原因且保留手动配置。
  await refresh('ok');assert.deepEqual(await counts(),[16,4]);
  await click('bind');await click('grid button:nth-child(14)');await q('choice').selectOption('config:c2');
  assert.equal(await q('bind-num').textContent(),'1');assert.equal(await q('skip-num').textContent(),'1');
  for(const [mode,expectedText] of [
   ['offline','未同步 · 连接工作台超时（请确认工作台已打开）'],
   ['403err','未同步 · 当前账号无目标店铺写权限'],
   ['unmatched','未同步 · 工作台未找到该商品（请核对 SPU/店铺）'],
   ['ambiguous','未同步 · 工作台匹配到多条商品（请进工作台核对）'],
   ['spuMismatch','未同步 · 页面 SPU 与工作台不一致']
  ]){
   await refresh(mode);
   assert.equal(await q('sync-info.good').count(),0);
   assert.equal(await q('sync-info').textContent(),expectedText+' · 已保留手动设置');
   assert.deepEqual(await counts(),[16,4]);
   assert.equal(await q('bind-num').textContent(),'1');
   assert.equal(await q('skip-num').textContent(),'1');
   assert.equal(await q('grid .custom').count(),1);
  }
  await click('close');await click('toggle');
  // 场景 0b（v0.3.7）：乔思伯官方旗舰店通过「更换配对码」绑定后自动触发 lookup() 并可成功回传。
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='乔思伯官方旗舰店';
   document.querySelector('header').textContent='乔思伯官方旗舰店';
   window.mode='none';window.store={};window.calls=0;window.lookupShops=[];
   window.prompt=()=>'23456:'+'b'.repeat(64);
   window.confirm=msg=>{window.lastConfirm=msg;return true;};
  });
  await click('close');await click('toggle');
  assert.equal(await q('shop').inputValue(),'乔思伯官方旗舰店');
  assert.equal(await q('sync-info').textContent(),'未同步 · 使用网页规格');
  assert.equal(await page.evaluate(()=>calls),0);
  await page.evaluate(()=>window.mode='ok');
  await click('change-pair');
  await q('sync-info.good').waitFor();
  assert.match(await page.evaluate(()=>window.lastConfirm),/可写店铺 乔思伯官方旗舰店/);
  assert.match(await page.evaluate(()=>window.lastConfirm),/v0\.3\.7/);
  assert.equal(await q('bound').textContent(),'已绑定 v0.2.94 · 乔思伯运营');
  assert.equal(await page.evaluate(()=>calls),1);
  assert.deepEqual(await page.evaluate(()=>window.lookupShops),['乔思伯官方旗舰店']);
  assert.match(await q('sync-info').textContent(),/已同步 · 乔思伯测试主机 · 参与 20 套/);
  assert.deepEqual(await counts(),[16,4]);
  await click('grid button:first-child');
  await click('send');
  await page.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
  assert.match(await q('note').innerText(),/已保存 · 乔思伯测试主机 · 乔思伯官方旗舰店 · 16 套 \/ 30 张 · 乔思伯运营 v0\.2\.94/);
  assert.equal(await page.evaluate(()=>window.lastIngest?.payload?.shop),'乔思伯官方旗舰店');
  assert.equal(await page.evaluate(()=>window.lastIngest?.scriptVersion),'0.3.7');
  // 还原页面店名继续后续场景。
  await page.evaluate(()=>{
   document.querySelector('header').dataset.shopName='演示店';
   document.querySelector('header').textContent='演示店';
   window.store={};window.mode='ok';
  });
  await click('close');await click('toggle');
  // 场景 0（v0.3.5）：交替双版「进阶版」/「进阶版32G+1T」分组跳过、一键跳过/恢复整版与完整规格简称。
  await refresh('dualGrouped');assert.deepEqual(await counts(),[10,10]);
  await click('skip');
  const gTitles=await page.locator('#dd-detail-map-trial-020 .skip-gtitle').allInnerTexts();
  assert.deepEqual(gTitles,['一版 · 进阶版（10 套）','二版 · 进阶版32G+1T（10 套）']);
  const firstSkipItem=await page.locator('#dd-detail-map-trial-020 .skip-group[data-version-index="1"] .skip-item').first().innerText();
  assert.equal(firstSkipItem,'配置1：12490F | 无卡 进阶版32G+1T');
  assert.ok(!firstSkipItem.includes('配置 11'));
  // 一键跳过二版整版 -> 一版 10 / 二版 0，按钮切为「恢复整版」；再点恢复整版 -> 回到 [10, 10]。
  const g2Btn=page.locator('#dd-detail-map-trial-020 .skip-group[data-version-index="1"] .skip-gbtn');
  assert.equal(await g2Btn.textContent(),'跳过整版');
  await g2Btn.click();
  assert.deepEqual(await counts(),[10,0]);assert.equal(await q('skip-num').textContent(),'10');
  assert.equal(await g2Btn.textContent(),'恢复整版');
  await g2Btn.click();
  assert.deepEqual(await counts(),[10,10]);assert.equal(await q('skip-num').textContent(),'0');
  assert.equal(await g2Btn.textContent(),'跳过整版');
  // 选首图 #9，验证双版同名缩略图底标紧凑且 title 为完整 shortName。
  await click('grid button:nth-child(9)');
  assert.equal(await q('grid button:nth-child(9) .cap').textContent(),'9 · 配置1·进阶版');
  assert.equal(await q('grid button:nth-child(9)').getAttribute('title'),'配置1：12490F | 无卡 进阶版');
  assert.equal(await q('grid button:nth-child(20) .cap').textContent(),'20 · 配置1·进阶版32G+1T');
  assert.equal(await q('grid button:nth-child(20)').getAttribute('title'),'配置1：12490F | 无卡 进阶版32G+1T');
  // 手工绑定 <optgroup> 分组与完整简称（绝无「配置 11 ·」假序号），及「已手工改动」清单显示完整简称。
  await click('bind');
  await click('grid button:nth-child(14)');
  const optGroups=await page.locator('#dd-detail-map-trial-020 #choice optgroup').evaluateAll(els=>els.map(e=>e.label));
  assert.deepEqual(optGroups,['一版 · 进阶版（10 套）','二版 · 进阶版32G+1T（10 套）']);
  const optTexts=await page.locator('#dd-detail-map-trial-020 #choice option').allTextContents();
  assert.ok(optTexts.includes('配置1：12490F | 无卡 进阶版'));
  assert.ok(optTexts.includes('配置1：12490F | 无卡 进阶版32G+1T'));
  assert.ok(optTexts.every(t=>!/^配置\s*1[1-9]\s*·/.test(t)));
  await q('choice').selectOption('config:v2_0');
  assert.match(await q('chg-list').innerText(),/#14 → 配置1：12490F \| 无卡 进阶版32G\+1T/);
  await click('preview');
  assert.match(await q('summary').innerText(),/第 14 张 → 二版 配置1：12490F \| 无卡 进阶版32G\+1T（手工）/);
  // 打开「跳过配置」并截图：同屏展示双版分组跳过配置（含跳过整版按钮）+ 缩略图 + 已手工改动完整简称。
  await click('skip');
  if(channel==='chrome'&&process.env.VERIFY_SHOT){
   await page.emulateMedia({colorScheme:'dark'});
   await q('grid').evaluate(g=>{g.children[13].scrollIntoView({block:'center'});});
   await page.locator('#dd-detail-map-trial-020 main').evaluate(m=>{
    const r=m.querySelector('#review'); if(r)r.hidden=true;
    const skips=m.querySelector('#skips'), o=m.querySelector('#options');
    const g2=o.querySelector('.skip-group[data-version-index="1"]');
    if(g2)o.scrollTop=Math.max(0,g2.offsetTop-o.offsetTop-76);
    m.scrollTop=Math.max(0,skips.offsetTop-56);
   });
   await page.locator('#dd-detail-map-trial-020 main').screenshot({path:process.env.VERIFY_SHOT});
  }
  await click('done');
  // 场景 1：20 套中 19 套无 SKU 普通配置 + 0 套升级包，点「跳过无 SKU 升级包」绝不误跳这 19 套。
  await click('close');await page.evaluate(()=>window.mode='twenty');await click('toggle');
  assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'0');
  await click('skip');
  assert.equal(await q('empty').textContent(),'跳过无 SKU 升级包');
  assert.match(await q('skip-tip').innerText(),/固定保护/);
  await click('empty');
  assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'0');
  assert.match(await q('note').innerText(),/没有无 SKU 升级包/);
  // 勾选跳过「配置 1」后，#9 必须显示「9 · 配置2」，#27 显示「27 · 配置20」，预览摘要同步输出真实配置号。
  await page.locator('#dd-detail-map-trial-020 .skip-item').first().click();
  assert.deepEqual(await counts(),[19,0]);assert.equal(await q('skip-num').textContent(),'1');
  assert.equal(await page.locator('#dd-detail-map-trial-020 .skip-item').first().evaluate(e=>e.classList.contains('skip-off')),true);
  assert.match(await page.locator('#dd-detail-map-trial-020 .skip-item').first().innerText(),/已跳过/);
  await click('grid button:nth-child(9)');
  assert.equal(await q('grid button:nth-child(9) .cap').textContent(),'9 · 配置2');
  assert.equal(await q('grid button:nth-child(27) .cap').textContent(),'27 · 配置20');
  assert.equal(await q('grid button:nth-child(28) .cap').textContent(),'28 · 原图');
  await click('preview');
  const sumText=await q('summary').innerText();
  assert.match(sumText,/第 9 张 → 一版 配置2/);
  assert.match(sumText,/第 27 张 → 一版 配置20/);
  assert.ok(!sumText.includes('第 9 张 → 一版 配置1'));
  // 勾选跳过「配置 1..配置 19」仅剩「配置 20」时，#9 必须显示「9 · 配置20」。
  for(let i=1;i<19;i++)await page.locator('#dd-detail-map-trial-020 .skip-item').nth(i).click();
  assert.deepEqual(await counts(),[1,0]);
  assert.equal(await q('grid button:nth-child(9) .cap').textContent(),'9 · 配置20');
  assert.equal(await q('grid button:nth-child(10) .cap').textContent(),'10 · 原图');
  await click('done');
  // 场景 2：无 autoSkippedConfigIds 字段时，前端兜底只跳过无 SKU 升级包，绝不跳过 19 套普通配置。
  await click('close');await page.evaluate(()=>window.mode='noUpgradeFallback');await click('toggle');
  assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'0');
  await click('skip');await click('empty');
  assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'0');
  assert.match(await q('note').innerText(),/没有无 SKU 升级包/);
  await click('close');await page.evaluate(()=>window.mode='oneUpgradeFallback');await click('toggle');
  assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'1');
  await click('skip');await click('clear');assert.deepEqual(await counts(),[21,0]);
  await click('empty');assert.deepEqual(await counts(),[20,0]);assert.equal(await q('skip-num').textContent(),'1');
  await click('close');await page.evaluate(()=>window.mode='ok');await click('toggle');
  assert.deepEqual(await counts(),[16,4]);
  await click('skip');await click('clear');assert.deepEqual(await counts(),[16,5]);await click('empty');await click('done');
  assert.deepEqual(await counts(),[16,4]);
  // 未选首图（start === 0）时，手工绑定与固定保护也必须实时高亮并展示在已改动清单。
  await click('bind');
  assert.equal(await q('changes').isVisible(),true);
  assert.match(await q('chg-empty').innerText(),/暂未改动/);
  await click('grid button:nth-child(14)');await q('choice').selectOption('config:c2');
  assert.equal(await q('grid .custom').count(),1);
  assert.match(await q('grid button:nth-child(14)').innerText(),/#14 样品2/);
  assert.equal(await q('grid button:nth-child(14) .tag').innerText(),'已改');
  assert.equal(await q('chg-empty').isVisible(),false);
  assert.equal(await q('bind-num').textContent(),'1');
  assert.match(await q('chg-title').innerText(),/1 项/);
  assert.match(await q('chg-list').innerText(),/#14 → 样品2/);
  await click('grid button:nth-child(20)');await q('choice').selectOption('protect');
  assert.equal(await q('grid .fixed').count(),1);
  assert.match(await q('grid button:nth-child(20)').innerText(),/#20 固定保护/);
  assert.equal(await q('grid button:nth-child(20) .tag').innerText(),'保护');
  assert.equal(await q('bind-num').textContent(),'2');
  assert.match(await q('chg-title').innerText(),/2 项/);
  // 验证重复绑定提示与转绑去重。
  await click('grid button:nth-child(18)');
  assert.match(await q('choice option[value="config:c2"]').textContent(),/已绑 #14/);
  await q('choice').selectOption('config:c2');
  assert.match(await q('note').innerText(),/已从 #14 改绑到 #18/);
  assert.equal(await q('grid button:nth-child(14)').evaluate(e=>e.classList.contains('custom')),false);
  assert.equal(await q('grid button:nth-child(18)').evaluate(e=>e.classList.contains('custom')),true);
  assert.equal(await q('bind-num').textContent(),'2');
  await click('grid button:nth-child(14)');await q('choice').selectOption('config:c2');
  // 点击清单项平滑滚回定位并切编辑框到对应图号。
  await q('grid').evaluate(g=>{g.scrollTop=0;});
  await page.locator('#dd-detail-map-trial-020 .chip[data-pos="14"] .chip-go').click();
  assert.equal(await q('slot').textContent(),'第 14 张');
  await page.waitForTimeout(250);
  const visible14=await q('grid').evaluate(g=>{const b=g.children[13].getBoundingClientRect(),r=g.getBoundingClientRect();return b.bottom>r.top&&b.top<r.bottom;});
  assert.equal(visible14,true);
  await page.locator('#dd-detail-map-trial-020 .chip[data-pos="20"] .chip-go').click();
  assert.equal(await q('slot').textContent(),'第 20 张');
  await page.waitForTimeout(250);
  const visible20=await q('grid').evaluate(g=>{const b=g.children[19].getBoundingClientRect(),r=g.getBoundingClientRect();return b.bottom>r.top&&b.top<r.bottom;});
  assert.equal(visible20,true);
  // 退出手工绑定编辑态后，已改图依然保持高亮，已改动清单保持可见；点击 × 即时撤销。
  await click('bind');
  assert.equal(await q('grid .custom').count(),1);assert.equal(await q('grid .fixed').count(),1);
  assert.equal(await q('changes').isVisible(),true);
  await page.locator('#dd-detail-map-trial-020 .chip[data-pos="20"] .chip-del').click();
  assert.equal(await q('grid .fixed').count(),0);assert.equal(await q('bind-num').textContent(),'1');
  await click('clear-binds');
  assert.equal(await q('grid .custom').count(),0);assert.equal(await q('bind-num').textContent(),'0');
  assert.equal(await q('changes').isVisible(),false);
  // 选定首图后再设手工/固定并做明暗模式纯白底与对比度全量核验。
  await click('grid button:first-child');await click('bind');
  for(const [i,value] of [[1,'protect'],[2,'config:c0']]){
   await click('grid button:nth-child('+i+')');await q('choice').selectOption(value);
  }
  assert.equal(await q('grid .fixed').count(),1);assert.equal(await q('grid .custom').count(),1);
  await click('skip');
  for(const colorScheme of ['light','dark']){
   await page.emulateMedia({colorScheme});
   const audit=await q('grid').evaluate(grid=>{
    const root=grid.getRootNode(),luma=color=>color.match(/\d+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const bgOf=s=>getComputedStyle(root.querySelector(s)).backgroundColor;
    const ratios=Object.fromEntries(['.fixed','.custom','.fixed .tag','.custom .tag','.a','.gap','.b','#sync-info','#note','#skip','#bind','#skip-num','#bind-num','#preview','#save','#export','#send','#shop','#spu','summary','small','#refresh','#empty','#clear','#done','#skip-tip','.skip-gtitle','.skip-gbtn','#options .skip-item:not(.skip-off)','#options .skip-item.skip-off','.skip-tag','#chg-title','#clear-binds','.chip-custom .chip-go','.chip-custom .chip-del','.chip-fixed .chip-go','.chip-fixed .chip-del','#slot','#choice','#auto','#close-ed','#ed-hint'].map(s=>{
     const el=root.querySelector(s),fg=luma(getComputedStyle(el).color);let bg=el;
     while(getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
     const back=luma(getComputedStyle(bg).backgroundColor);
     return [s,+((Math.max(fg,back)+.05)/(Math.min(fg,back)+.05)).toFixed(2)];
    }));
    const main=root.querySelector('main');
    const whites=Object.fromEntries(['main','#toggle','header','footer','#shop','#spu','#a','#b','#refresh','#scan','#restore','#side','#close','#send','#choice','#urls','#clear','#auto','#close-ed','#clear-binds','.skip-group','#options .skip-item:not(.skip-off)'].map(s=>[s,bgOf(s)]));
    const surfaces=Object.fromEntries([['#changes','rgb(248, 250, 255)'],['#skips','rgb(247, 249, 252)'],['#editor','rgb(250, 248, 255)'],['#review','rgb(242, 246, 252)']].map(([s,expected])=>[s,{actual:bgOf(s),expected}]));
    return {colorScheme:getComputedStyle(root.host).colorScheme,overflow:main.scrollWidth>main.clientWidth,whites,surfaces,ratios};
   });
   console.log(channel,colorScheme,JSON.stringify(audit.ratios));
   assert.equal(audit.colorScheme,'light');
   assert.equal(audit.overflow,false);
   for(const [sel,bg] of Object.entries(audit.whites))assert.equal(bg,'rgb(255, 255, 255)',sel+' must stay pure white under '+colorScheme);
   for(const [sel,{actual,expected}] of Object.entries(audit.surfaces))assert.equal(actual,expected,sel+' must stay light surface under '+colorScheme);
   assert.ok(Math.min(...Object.values(audit.ratios))>=4.5);
  }
  await click('done');
  await click('grid button:first-child');await click('auto');assert.equal(await q('grid .fixed').count(),0);
  await q('a').fill('15');await refresh('ok');await click('scan');assert.deepEqual(await counts(),[15,4]);
  await click('close');await page.evaluate(()=>window.mode='saved');await click('toggle');
  assert.deepEqual(await counts(),[19,0]);assert.equal(await q('grid .fixed').count(),1);
  await refresh('late');await page.evaluate(()=>{history.pushState({},'','?product_id=777');late();});
  await q('toggle').waitFor();assert.equal(await q('bind-num').textContent(),'0');assert.equal(await q('sync-info.good').count(),0);
  assert.ok(!await page.evaluate(()=>window.invalid));assert.deepEqual(errors,[]);
  console.log(channel,'PASS');
 }finally{await browser.close();}
}
(async()=>{for(const channel of ['chrome','msedge'])await run(channel);})();
