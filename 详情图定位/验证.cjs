// 本机浏览器离线模拟。拦截所有请求，只返回测试数据，不访问抖店。
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const script = fs.readFileSync(path.join(__dirname,'抖店详情图定位.user.js'),'utf8');
const old = fs.readFileSync(path.join(__dirname,'../规格图快速删除/抖店规格图快速删除.user.js'),'utf8');
const pid = '99998888777766665555';
const html = '<meta charset=utf-8><style>body{background:#f2f5fa;font:16px Microsoft YaHei;padding:20px}section{width:480px;background:white;padding:20px}section img{width:110px;margin:4px}input{width:100px}</style>'+
  '<h2>模拟商品编辑页 · 离线测试</h2><header data-shop-name="演示旗舰店">演示旗舰店</header><input name=spu value="不应采用"><div attr-field-id="上市时间"><input value="001234567890123456789"></div>'+
  '<div id="skuValue-款式"><div><input type=text value="白色"><picture><img width=32 src="https://img.test/1"></picture></div></div>'+
  '<table><thead><tr><th>款式</th><th>SKUID</th></tr></thead><tbody><tr><td>白色</td><td>11112222333344445555</td></tr></tbody></table>'+
  '<h3>商品详情</h3><section data-detail-images>'+[1,2,3,4,5,6,7,1].map(i=>'<img src="https://img.test/'+i+'?token=mock">').join('')+'</section>';
async function run(channel) {
  const browser = await chromium.launch({channel,headless:true});
  try {
    const p = await browser.newPage({viewport:{width:1080,height:938}});
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):
      r.fulfill({contentType:'image/svg+xml',headers:{'Access-Control-Allow-Origin':'*'},body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="130"><rect width="120" height="130" fill="'+['','#344253','#305695','#305695','#95602b','#216e63','#216e63','#344253'][+(new URL(r.request().url()).pathname.match(/HASH(\d+)/)?.[1] || new URL(r.request().url()).pathname.slice(1))%7 || 7]+'"/><text x="12" y="35" fill="white">DEMO / '+(new URL(r.request().url()).pathname.match(/HASH(\d+)/)?.[1] || new URL(r.request().url()).pathname.slice(1))+'</text><path stroke="#fff" opacity=".55" stroke-width="4" d="M12 56h90M12 70h58M12 84h77M12 98h48"/></svg>'}));
    await p.goto('https://fxg.jinritemai.com/ffa/g/create?product_id='+pid);
    await p.evaluate(old);
    // 模拟仍在页面中的上一版独立实例。
    await p.evaluate(()=>{const el=document.createElement('div');el.id='dd-detail-map-trial';document.body.append(el)});
    await p.evaluate(()=> {
      // 页面世界的模拟 React 属性只供隔离桥读取。
      const spec_detail=[{name:'款式',spec_values:[{id:'55',name:'白色',img_url:'https://img.test/1'}]}];
      const sku_detail=['11112222333344445555','11112222333344445556'].map(sku_id=>({sku_id,spec_detail_ids:['55']}));
      const editor={originData:{product_id:'99998888777766665555',sku_detail},form:{nodeArray:k=>({state:{value:({spec_detail,sku_detail})[k]}})}};
      document.querySelector('[id^=skuValue]').__reactFiber$demo={memoizedState:{memoizedState:[null,[null,editor]]}};
    });
    const c = await p.context().newCDPSession(p);
    const {frameTree} = await c.send('Page.getFrameTree');
    const {executionContextId:contextId} = await c.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'trial'});
    async function iso(expression) {
      const r = await c.send('Runtime.evaluate',{contextId,expression,returnByValue:true});
      if(r.exceptionDetails) throw Error(r.exceptionDetails.exception.description);
      return r.result.value;
    }
    await iso('var db=new Map, GM_getValue=(k,d)=>db.get(k)??d, GM_setValue=(k,v)=>db.set(k,v);'+script);
    await iso(script);
    assert.equal(await p.locator('#dd-detail-map-trial-020').count(),1);
    const q = s=>p.locator('#dd-detail-map-trial-020').locator(s), click = s=>q(s).click({timeout:2500});
    const note = ()=>q('#note').innerText();
    const totalInput = ()=>q('#total-count');
    const totalValue = async ()=>Number(await totalInput().inputValue());
    await click('#toggle');
    assert.match(await q('#stats').innerText(),/2 个 SKU/);
    // 最极简顶栏：只显示 1 个总张数输入框，无多余版本分段或加段按钮。
    assert.equal(await q('#total-count').count(),1);
    assert.equal(await q('#bands').count(),0);
    assert.equal(await q('#add-band').count(),0);
    assert.equal(await totalValue(),1);
    assert.equal(await q('#gap-summary').isHidden(),true);
    assert.equal(await q('#clear-gaps').isHidden(),true);
    await click('#grid button:nth-child(8)');
    await totalInput().fill('2');
    assert.match(await note(),/越界/);
    await click('#grid button:nth-child(2)');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/第 3 张 → 配置2/);
    assert.ok(!(await q('#summary').innerText()).includes('一版'));
    // 最极简标间隔图：总张数设为 4，点「标间隔图」跳过 #4，后续配置自动顺移至 #5、#6。
    await totalInput().fill('4');
    await click('#gap-btn');
    assert.equal(await q('#gap-btn').getAttribute('aria-pressed'),'true');
    await click('#grid button:nth-child(4)');
    assert.equal(await q('#gap-num').textContent(),'1');
    assert.equal(await q('#gap-summary').textContent(),'含 1 张间隔图');
    assert.equal(await q('#clear-gaps').isVisible(),true);
    await click('#gap-btn');
    assert.equal(await q('#gap-btn').getAttribute('aria-pressed'),'false');
    await click('#preview');
    assert.match(await note(),/重复/);
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid .band-0').count(),4);
    assert.match(await q('#summary').innerText(),/第 4 张 → 保留间隔图/);
    assert.match(await q('#summary').innerText(),/第 5 张 → 配置3/);
    assert.match(await q('#summary').innerText(),/第 6 张 → 配置4/);
    await click('#ok');
    if (!process.env.NO_ARTIFACTS) await p.screenshot({path:path.join(__dirname,channel+'.png')});
    await click('#save');
    assert.equal(await iso('db.size'),1);
    // 在隔离世界模拟脚本管理器回调，确认失败时仍能导出。
    await click('#send');
    assert.match(await note(),/授权访问/);
    await click('#preview');await click('#ok');
    await iso("var prompt=()=> '12345:'+'a'.repeat(32), GM_xmlhttpRequest, sent;");
    // 未获明确保存回执时，不得提示保存成功。
    for(const [callback,message] of [['onload({status:403})',/配对码/],['onerror()',/无法连接/],['ontimeout()',/超时/],['onabort()',/中断/]]){
      await iso('GM_xmlhttpRequest=o=>{sent=o;o.'+callback+'}');
      await click('#send');
      assert.match(await note(),message);
      assert(await iso("sent.anonymous && sent.method==='GET' && sent.url.startsWith('http://127.0.0.1:12345/bridge/handshake/')"));
    }
    const download = p.waitForEvent('download',{timeout:4000});
    await click('#export');
    const bytes = fs.readFileSync(await (await download).path(),'utf8');
    const j = JSON.parse(bytes);
    assert.equal(j.productId,pid);
    // 头部零和长 ID 在面板、预览、GM 回读、下载中均须原样保留。
    const spu = '001234567890123456789';
    assert.equal(await q('#spu').inputValue(),spu);
    assert.equal(await q('#spu').getAttribute('placeholder'),'上市时间（仅供参考，按链接 ID 核对）');
    assert((await q('#summary').innerText()).includes('演示旗舰店 · 链接商品 ID '+pid));
    assert((await q('#summary').innerText()).includes('上市时间（参考）：'+spu));
    assert.equal(await iso('JSON.parse([...db.values()][0]).spu'),spu);
    assert.equal(j.spu,spu);
    assert.equal(j.detected.spu,spu);
    assert.equal(j.shared[0].skuIds[1],'11112222333344445556');
    assert(!bytes.includes('token'));
    assert.deepEqual(j.counts,[4,0]);
    assert.deepEqual(j.layoutBands,[{count:2,gapAfter:1},{count:2,gapAfter:0}]);
    assert.deepEqual(j.detail.map(x=>x.number),[null,1,2,null,3,4,null,null]);
    assert.ok(j.detail.filter(x=>x.number!=null).every(x=>x.role==='v1'));
    assert.ok(!j.detail.some(x=>x.role==='v2'));
    if (!process.env.NO_ARTIFACTS) fs.writeFileSync(path.join(__dirname,'模拟导出.json'),bytes);
    // 离线模式直点缩略图角标标间隔（越界检测与再次点击取消）、保存与新版 layoutBands 回读。
    await totalInput().fill('6');
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid .band-0').count(),6);
    await click('#grid button:nth-child(7) .gap-pin');
    assert.match(await note(),/越界/);
    assert.equal(await q('#grid .gap').count(),2);
    await click('#grid button:nth-child(7) .gap-pin');
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid .band-0').count(),6);
    await click('#preview');
    await click('#ok');
    await click('#save');
    const saved3 = await iso('JSON.parse([...db.values()][0])');
    assert.deepEqual(saved3.counts,[6,0]);
    assert.deepEqual(saved3.layoutBands,[{count:2,gapAfter:1},{count:4,gapAfter:0}]);
    assert.ok(saved3.detail.filter(x=>x.number!=null).every(x=>x.role==='v1'));
    await click('#close');
    assert.equal(await q('#grid button').count(),0);
    await click('#toggle');
    await click('#restore');
    assert.equal(await totalValue(),6);
    assert.equal(await q('#gap-num').textContent(),'1');
    assert.equal(await q('#gap-summary').textContent(),'含 1 张间隔图');
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid .band-0').count(),6);
    // 离线模式「读取已存定位」兼容旧版仅有 counts: [a, b]（无 layoutBands）的本地记录。
    await iso(`(() => {
      const k = [...db.keys()][0];
      const rec = JSON.parse(db.get(k));
      delete rec.layoutBands;
      rec.counts = [2, 2];
      rec.start = 2;
      db.set(k, JSON.stringify(rec));
    })()`);
    await click('#restore');
    assert.equal(await totalValue(),4);
    assert.equal(await q('#gap-num').textContent(),'1');
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid .band-0').count(),4);
    // 一键清除间隔图后恢复连续无间隔。
    await click('#clear-gaps');
    assert.equal(await q('#gap-num').textContent(),'0');
    assert.equal(await q('#gap-summary').isHidden(),true);
    assert.equal(await q('#grid .gap').count(),0);
    assert.equal(await q('#grid .band-0').count(),4);
    assert.equal(await q('#pick').count(),0);
    assert.equal(await q('button').filter({hasText:'框选图组'}).count(),0);
    await p.evaluate(()=>document.querySelector('section img').removeAttribute('src'));
    await click('#scan');
    await click('#grid button:first-child');
    await click('#preview');
    assert.match(await note(),/未加载/);
    await click('#edit summary');
    await q('#urls').fill('https://img.test/2\nhttps://img.test/3');
    await click('#apply');
    await totalInput().fill('2');
    await click('#grid button:first-child');
    await click('#preview');
    await click('#ok');
    await p.evaluate(()=>document.querySelector('section img').src='https://img.test/5');
    await click('#save');
    assert.match(await note(),/页面已变化/);
    await p.evaluate(()=>document.querySelector('header').dataset.shopName='第二店');
    await q('main').waitFor({state:'hidden',timeout:2000});
    await click('#toggle');
    await click('#restore');
    assert.match(await note(),/无记录/);
    await p.evaluate(()=>history.pushState({},'', '?product_id=99999'));
    await q('main').waitFor({state:'hidden',timeout:2000});
    await click('#toggle');
    assert(await q('main').isHidden());
    await p.evaluate(()=>{
      delete document.querySelector('[id^=skuValue]').__reactFiber$demo;
      document.querySelector('[attr-field-id="上市时间"] input').value='';
    });
    await click('#toggle');
    assert.equal(await q('#spu').inputValue(),'');
    await click('#grid button:first-child');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/链接商品 ID 99999/);
    assert.match(await q('#summary').innerText(),/上市时间（参考）：为空（按链接核对）/);
    assert.ok(!(await note()).includes('SPU 缺失'));
    await q('#spu').fill('  00012345678901234567  ');
    await click('#scan');
    assert.equal(await q('#spu').inputValue(),'00012345678901234567');
    await click('#grid button:first-child');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/上市时间（参考）：00012345678901234567/);
    await click('#close');
    await p.evaluate(()=>{history.back()});
    await p.waitForURL('**/*'+pid);
    await p.evaluate(()=>delete document.querySelector('[id^=skuValue]').__reactFiber$demo);
    await click('#toggle');
    assert.match(await q('#stats').innerText(),/DOM.*1 个 SKU/);
    await click('#close');
    // 重复展开收起，强制回收后观察 DOM 与监听器数量。
    const samples=[];
    for(let n=0;n<3;n++){
      await p.evaluate(()=>{const root=document.querySelector('#dd-detail-map-trial-020').shadowRoot;
        for(let i=0;i<12;i++) for(const id of ['toggle','close']) root.getElementById(id).click();});
      await p.waitForTimeout(300);
      await c.send('HeapProfiler.collectGarbage');
      samples.push(await c.send('Memory.getDOMCounters'));
    }
    assert(samples[2].jsEventListeners <= samples[0].jsEventListeners+3);
    // 按真实页反馈构造双视图，含 6 张普通版占位、隐藏副本和 1 个默认规格。
    await p.evaluate(()=>{
      document.querySelector('header').outerHTML='<div hidden class="index_shopTitle__abc"><div title="演示旗舰店" class="index_userName__abc">演示旗舰店</div></div>';
      document.querySelector('[attr-field-id="上市时间"] input').value='1234567890123456789';
      const el=document.querySelector('[id^=skuValue]');
      const spec_detail=[{name:'默认',spec_values:[{name:'默认',id:'10000000000000000000'}]},
        {name:'款式',spec_values:Array.from({length:15},(_,i)=>({id:String(i+1),name:'配置'+(i+1),img_url:'https://img.test/'+(i+1)}))}];
      const sku_detail=spec_detail[1].spec_values.map(v=>({sku_id:'1111222233334444'+v.id.padStart(4,'0'),spec_detail_ids:['10000000000000000000',v.id]}));
      const editor={originData:{product_id:'99998888777766665555',sku_detail},form:{nodeArray:k=>({state:{value:({spec_detail,sku_detail})[k]}})}};
      el.__reactFiber$demo={memoizedState:{memoizedState:[null,[null,editor]]}};
      const items=Array.from({length:34},(_,i)=>'ecom-shop-material/png_m_HASH'+(i+1)+'_sx_425961_www1000-1336');
      document.querySelector('section').outerHTML='<div class="style_root__a" style="width:375px">'+items.map(x=>'<img width=80 src="https://p3-aio.ecombdimg.com/obj/'+x+'">').join('')+'</div>'+
        '<div class="styles_previewInstanceImgSortableList__b">'+items.map((x,i)=>'<img width=80 src="'+(i>=28?'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==':'https://p3-aio.ecombdimg.com/'+x+'~tplv-qzsgku4lz6-fxg-image:0:q75.'+(i%2?'image':'avis'))+'">').join('')+'</div>';
      const copy=document.querySelector('.style_root__a').cloneNode(true);
      copy.hidden=true;document.body.append(copy);
    });
    await p.waitForFunction(()=>[...document.images].every(e=>e.complete));
    await click('#toggle');
    assert.equal(await q('#shop').inputValue(),'演示旗舰店');
    assert.equal(await q('#spu').inputValue(),'1234567890123456789');
    assert.equal(await q('#candidate').count(),0);
    assert.match(await q('#stats').innerText(),/15 个规格值 \/ 15 个 SKU/);
    assert.equal(await totalValue(),15);
    assert.equal(await q('#grid button').count(),34);
    await click('#grid button:nth-child(8)');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/第 22 张 → 配置15/);
    assert.ok(!(await q('#summary').innerText()).includes('一版'));
    assert.equal(await q('#grid .band-0').count(),15);
    assert.match(await q('#summary').innerText(),/演示旗舰店 · 链接商品 ID 99998888777766665555/);
    assert.match(await q('#summary').innerText(),/上市时间（参考）：1234567890123456789/);
    const keys=await q('#grid button').evaluateAll(btn=>btn.map(b=>b.title));
    for(let i=0;i<34;i++) assert.equal(keys[i],'https://p3-aio.ecombdimg.com/obj/ecom-shop-material/png_m_HASH'+(i+1)+'_sx_425961_www1000-1336');
    if (!process.env.NO_ARTIFACTS) await p.screenshot({path:path.join(__dirname,channel+'-34.png')});
    await p.evaluate(()=>document.querySelector('.styles_previewInstanceImgSortableList__b img').src='https://p3-aio.ecombdimg.com/ecom-shop-material/png_m_DIFFERENT_sx_425961_www1000-1336~tplv-demo.image');
    await p.waitForFunction(()=>[...document.images].every(e=>e.complete));
    await click('#scan');
    assert.match(await note(),/不一致/);
    await p.evaluate(()=>document.querySelector('.style_root__a').hidden=true);
    await click('#scan');
    assert.match(await note(),/占位/);
    assert.equal(await q('#grid button').count(),34);
    await click('#grid button:nth-child(8)');
    await click('#preview');
    assert.match(await note(),/未加载/);
    await click('#close');
    await p.evaluate(()=>document.querySelector('.index_userName__abc').title='另一个店');
    await click('#toggle');
    assert.equal(await q('#shop').inputValue(),'');
    // 隔离世界回归（v0.3.7 + v0.3.8）：乔思伯官方旗舰店绑定后自动触发 lookup（6000ms），
    // 直接渲染 3 版本真实名称，并回传不区分版本的 counts + layoutBands + role:'v1'。
    await click('#close');
    await p.evaluate(()=>{
      const user=document.querySelector('.index_userName__abc');
      user.title='乔思伯官方旗舰店';user.textContent='乔思伯官方旗舰店';
      document.querySelector('.style_root__a').hidden=false;
      document.querySelector('.styles_previewInstanceImgSortableList__b').hidden=true;
    });
    await iso(`
      var confirmMsg='', lookupTimeout=0, lookupCount=0, ingestPayload=null;
      prompt=()=> '23456:'+'c'.repeat(64);
      confirm=m=>{confirmMsg=m;return true;};
      GM_xmlhttpRequest=o=>{
        if(o.url.includes('/bridge/handshake/')) return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
          ok:true,protocolVersion:2,workbench:{appVersion:'0.2.95'},
          account:{uid:'u_jonsbo',displayName:'乔思伯专员',writableShops:['jonsbo']},
          acceptedSchemas:['doudian.detail-map.v1'],minScriptVersions:{'doudian.detail-map':'0.3.8'}
        })}),0);
        if(o.url.endsWith('/bridge/lookup')){
          lookupCount++; lookupTimeout=o.timeout;
          const req=JSON.parse(o.data);
          const vers=['标准版','高级版','豪华版'];
          return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
            ok:true,status:'unique',productName:'乔思伯三版测试主机',spu:req.payload.spu,
            versions:vers,versionCounts:[5,5,5],counts:[15,0],
            configs:Array.from({length:15},(_,i)=>({
              id:'j'+i,number:i+1,name:'配置'+(i+1),version:vers[Math.floor(i/5)],versionIndex:Math.floor(i/5),hasSku:true
            })),
            autoSkippedConfigIds:[],savedMap:{exists:false}
          })}),0);
        }
        if(o.url.includes('/bridge/ingest/')){
          const req=JSON.parse(o.data);
          ingestPayload=req;
          return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
            ok:true,status:'saved',matchedProductName:'乔思伯三版测试主机',shopName:req.payload.shop,
            configCount:15,imageCount:req.payload.detail.length,accountDisplayName:'乔思伯专员',workbenchVersion:'0.2.95'
          })}),0);
        }
      };
    `);
    await click('#toggle');
    assert.equal(await q('#shop').inputValue(),'乔思伯官方旗舰店');
    await click('#change-pair');
    await q('#sync-info.good').waitFor({timeout:3000});
    assert.equal(await iso('lookupCount'),1);
    assert.equal(await iso('lookupTimeout'),6000);
    assert.match(await iso('confirmMsg'),/可写店铺 乔思伯官方旗舰店/);
    assert.match(await iso('confirmMsg'),/v0\.3\.8/);
    assert.match(await q('#sync-info').innerText(),/已同步 · 乔思伯三版测试主机 · 参与 15 套/);
    assert.equal(await q('#total-count').count(),1);
    assert.equal(await totalValue(),15);
    await click('#grid button:nth-child(8)');
    assert.equal(await q('#grid .band-0').count(),15);
    assert.equal(await q('#grid .gap').count(),0);
    // 使用「标间隔图」跳过 #13 与 #19 两张分隔图，后续配置自动顺移，推导 3 段 layoutBands。
    await click('#gap-btn');
    await click('#grid button:nth-child(13)');
    await click('#grid button:nth-child(19)');
    await click('#gap-btn');
    assert.equal(await q('#grid .band-0').count(),15);
    assert.equal(await q('#grid .gap').count(),2);
    assert.equal(await q('#gap-summary').textContent(),'含 2 张间隔图');
    await click('#send');
    await p.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
    const sentIngest = await iso('ingestPayload');
    assert.equal(sentIngest.scriptVersion,'0.3.8');
    assert.equal(sentIngest.payload.shop,'乔思伯官方旗舰店');
    assert.deepEqual(sentIngest.payload.counts,[15,0]);
    assert.deepEqual(sentIngest.payload.layoutBands,[{count:5,gapAfter:1},{count:5,gapAfter:1},{count:5,gapAfter:0}]);
    const mappedSlots = sentIngest.payload.detail.filter(x=>x.number!=null);
    assert.equal(mappedSlots.length,15);
    assert.ok(mappedSlots.every(x=>x.role==='v1'&&typeof x.configId==='string'));
    assert.ok(!sentIngest.payload.detail.some(x=>x.role==='v2'));
    assert.match(await note(),/已保存 · 乔思伯三版测试主机 · 乔思伯官方旗舰店 · 15 套 \/ 34 张 · 乔思伯专员 v0\.2\.95/);
    // 事项 #450 回归：按抖店链接商品 ID 同步与核对，不看「上市时间」（上市时间不同或为空均正常同步，仅温和提示）。
    await click('#close');
    const routeId = '1234567890123456787';
    const oldListedSpu = '1234567890123456788';
    await p.evaluate(({routeId, oldListedSpu}) => {
      history.pushState({}, '', '?product_id=' + routeId);
      const el = document.querySelector('[id^=skuValue]');
      el.__reactFiber$demo.memoizedState.memoizedState[1][1].originData.product_id = routeId;
      document.querySelector('[attr-field-id="上市时间"] input').value = oldListedSpu;
    }, {routeId, oldListedSpu});
    await iso(`
      ingestPayload = null;
      const origReq = GM_xmlhttpRequest;
      GM_xmlhttpRequest = o => {
        if (o.url.endsWith('/bridge/lookup')) {
          lookupCount++; lookupTimeout = o.timeout;
          const vers = ['标准版','高级版','豪华版'];
          return setTimeout(() => o.onload({status:200, responseText: JSON.stringify({
            ok:true, status:'unique', productName:'乔思伯三版测试主机', spu:'1234567890123456787',
            versions:vers, versionCounts:[5,5,5], counts:[15,0],
            configs:Array.from({length:15},(_,i)=>({
              id:'j'+i, number:i+1, name:'配置'+(i+1), version:vers[Math.floor(i/5)], versionIndex:Math.floor(i/5), hasSku:true
            })),
            autoSkippedConfigIds:[], savedMap:{exists:false}
          })}), 0);
        }
        return origReq(o);
      };
    `);
    await click('#toggle');
    await q('#sync-info.good').waitFor({timeout:3000});
    assert.match(await q('#sync-info').innerText(),/已同步 · 乔思伯三版测试主机 · 参与 15 套 · 上市时间不同（已按链接核对）/);
    assert.equal(await totalValue(),15);
    await click('#grid button:nth-child(8)');
    await click('#preview');
    const diffSummary = await q('#summary').innerText();
    assert.match(diffSummary,/乔思伯官方旗舰店 · 链接商品 ID 1234567890123456787/);
    assert.match(diffSummary,/上市时间（参考）：1234567890123456788（与工作台不同，已按链接核对）/);
    assert.ok(!(await note()).includes('SPU 缺失'));
    await click('#send');
    await p.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
    const diffIngest = await iso('ingestPayload');
    assert.equal(diffIngest.payload.productId, routeId);
    assert.equal(diffIngest.payload.spu, oldListedSpu);
    assert.equal(diffIngest.payload.detected.spu, oldListedSpu);
    // 页面「上市时间」为空时同样正常同步（.good），不提示「SPU 缺失」，可正常预览并回传工作台。
    await click('#close');
    await p.evaluate(() => { document.querySelector('[attr-field-id="上市时间"] input').value = ''; });
    await iso('ingestPayload = null;');
    await click('#toggle');
    await q('#sync-info.good').waitFor({timeout:3000});
    assert.equal(await q('#spu').inputValue(),'');
    assert.equal(await q('#spu').getAttribute('placeholder'),'上市时间（仅供参考，按链接 ID 核对）');
    const emptySyncText = await q('#sync-info').innerText();
    assert.match(emptySyncText,/已同步 · 乔思伯三版测试主机 · 参与 15 套/);
    assert.ok(!emptySyncText.includes('上市时间不同'));
    assert.equal(await totalValue(),15);
    await click('#grid button:nth-child(8)');
    await click('#preview');
    const emptySummary = await q('#summary').innerText();
    assert.match(emptySummary,/乔思伯官方旗舰店 · 链接商品 ID 1234567890123456787/);
    assert.match(emptySummary,/上市时间（参考）：为空（按链接核对）/);
    assert.ok(!(await note()).includes('SPU 缺失'));
    await click('#send');
    await p.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
    const emptyIngest = await iso('ingestPayload');
    assert.equal(emptyIngest.payload.productId, routeId);
    assert.equal(emptyIngest.payload.spu, '');
    assert.equal(emptyIngest.payload.detected.spu, '');
    // P0 回归（A冲榜新 1234567890123456787）：严禁按版本重排配置顺序！
    // 配置1..8 标准版 + 配置9 标准版主播推荐 + 配置10..22 标准版 + 配置23 进阶版主播推荐，
    // 选首图 #3 时，#11 必须精准映射配置9（标准版主播推荐）、#12 映射配置10（标准版）、#25 映射配置23（进阶版主播推荐）。
    await click('#close');
    await iso(`
      ingestPayload = null;
      const prevReq = GM_xmlhttpRequest;
      GM_xmlhttpRequest = o => {
        if (o.url.endsWith('/bridge/lookup')) {
          const mk = (n, ver, vi) => ({
            id: 'a_' + n, number: n, name: '配置' + n, version: ver,
            shortName: '配置' + n + ' · ' + ver, versionIndex: vi, hasSku: true
          });
          const configs = [
            ...Array.from({length:8}, (_, i) => mk(i + 1, '标准版', 0)),
            mk(9, '标准版主播推荐', 1),
            ...Array.from({length:13}, (_, i) => mk(i + 10, '标准版', 0)),
            mk(23, '进阶版主播推荐', 2)
          ];
          return setTimeout(() => o.onload({status:200, responseText: JSON.stringify({
            ok:true, status:'unique', productName:'A冲榜新', spu:'1234567890123456787',
            versions:['标准版','标准版主播推荐','进阶版主播推荐'],
            versionRuns:[
              {version:'标准版', versionIndex:0, count:8},
              {version:'标准版主播推荐', versionIndex:1, count:1},
              {version:'标准版', versionIndex:0, count:13},
              {version:'进阶版主播推荐', versionIndex:2, count:1}
            ],
            counts:[23,0], configs, autoSkippedConfigIds:[], savedMap:{exists:false}
          })}), 0);
        }
        return prevReq(o);
      };
    `);
    await click('#toggle');
    await q('#sync-info.good').waitFor({timeout:3000});
    assert.equal(await q('#total-count').count(),1);
    assert.equal(await totalValue(),23);
    assert.equal(await q('#gap-num').textContent(),'0');
    await click('#grid button:nth-child(3)');
    assert.equal(await q('#grid .gap').count(),0);
    assert.equal(await q('#grid button:nth-child(11)').getAttribute('title'),'配置9 · 标准版主播推荐');
    assert.equal(await q('#grid button:nth-child(11) .cap').textContent(),'11 · 配置9');
    assert.equal(await q('#grid button:nth-child(12)').getAttribute('title'),'配置10 · 标准版');
    assert.equal(await q('#grid button:nth-child(12) .cap').textContent(),'12 · 配置10');
    assert.equal(await q('#grid button:nth-child(25)').getAttribute('title'),'配置23 · 进阶版主播推荐');
    assert.equal(await q('#grid button:nth-child(25) .cap').textContent(),'25 · 配置23');
    // 直点 #11 角标标为间隔原图：配置9 顺移至 #12、配置10 顺移至 #13、配置23 顺移至 #26；再次点击取消自动移回！
    await click('#grid button:nth-child(11) .gap-pin');
    assert.equal(await q('#grid .gap').count(),1);
    assert.equal(await q('#grid button:nth-child(11) .cap').textContent(),'11 · 间隔');
    assert.equal(await q('#grid button:nth-child(12)').getAttribute('title'),'配置9 · 标准版主播推荐');
    assert.equal(await q('#grid button:nth-child(13)').getAttribute('title'),'配置10 · 标准版');
    assert.equal(await q('#grid button:nth-child(26)').getAttribute('title'),'配置23 · 进阶版主播推荐');
    await click('#grid button:nth-child(11) .gap-pin');
    assert.equal(await q('#grid .gap').count(),0);
    assert.equal(await q('#grid button:nth-child(11)').getAttribute('title'),'配置9 · 标准版主播推荐');
    assert.equal(await q('#grid button:nth-child(25)').getAttribute('title'),'配置23 · 进阶版主播推荐');
    await click('#preview');
    const aSummary = await q('#summary').innerText();
    assert.match(aSummary,/第 11 张 → 配置9 · 标准版主播推荐/);
    assert.match(aSummary,/第 12 张 → 配置10 · 标准版/);
    assert.match(aSummary,/第 25 张 → 配置23 · 进阶版主播推荐/);
    await click('#send');
    await p.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
    const aIngest = await iso('ingestPayload');
    assert.deepEqual(aIngest.payload.counts,[23,0]);
    assert.deepEqual(aIngest.payload.layoutBands,[{count:23,gapAfter:0}]);
    assert.equal(aIngest.payload.detail[10].configId,'a_9');
    assert.equal(aIngest.payload.detail[10].number,9);
    assert.equal(aIngest.payload.detail[11].configId,'a_10');
    assert.equal(aIngest.payload.detail[11].number,10);
    assert.equal(aIngest.payload.detail[24].configId,'a_23');
    assert.equal(aIngest.payload.detail[24].number,23);
    assert.deepEqual(errors,[]);
    console.log(channel,browser.version(),'PASS',JSON.stringify(samples));
  } finally { await browser.close(); }
}
(async()=>{for(const channel of ['chrome','msedge'])await run(channel)})();
