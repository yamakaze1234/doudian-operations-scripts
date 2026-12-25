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
    await click('#toggle');
    assert.match(await q('#stats').innerText(),/2 个 SKU/);
    await click('#grid button:nth-child(8)');
    await q('#a').fill('2');
    assert.match(await note(),/越界/);
    await click('#grid button:nth-child(2)');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/配置2/);
    await q('#b').fill('2');
    await click('#preview');
    assert.match(await note(),/重复/);
    assert.equal(await q('.gap').count(),1);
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
    assert((await q('#summary').innerText()).includes('SPU '+spu));
    assert.equal(await iso('JSON.parse([...db.values()][0]).spu'),spu);
    assert.equal(j.spu,spu);
    assert.equal(j.detected.spu,spu);
    assert.equal(j.shared[0].skuIds[1],'11112222333344445556');
    assert(!bytes.includes('token'));
    assert.deepEqual(j.detail.map(x=>x.number),[null,1,2,null,3,4,null,null]);
    if (!process.env.NO_ARTIFACTS) fs.writeFileSync(path.join(__dirname,'模拟导出.json'),bytes);
    await click('#close');
    assert.equal(await q('#grid button').count(),0);
    await click('#toggle');
    await click('#restore');
    assert.equal(await q('.b').count(),2);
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
    await q('#b').fill('0');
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
    await q('#spu').fill('  00012345678901234567  ');
    await click('#scan');
    assert.equal(await q('#spu').inputValue(),'00012345678901234567');
    await click('#grid button:first-child');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/SPU 00012345678901234567/);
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
      const items=Array.from({length:34},(_,i)=>'ecom-shop-material/png_m_HASH'+(i+1)+'_sx_123456_www1000-1336');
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
    assert.equal(await q('#a').inputValue(),'15');
    assert.equal(await q('#b').inputValue(),'0');
    assert.equal(await q('#grid button').count(),34);
    await click('#grid button:nth-child(8)');
    await click('#preview');
    assert.match(await q('#summary').innerText(),/第 22 张 → 一版 配置15/);
    assert.equal(await q('#grid .a').count(),15);
    assert.match(await q('#summary').innerText(),/SPU 1234567890123456789/);
    const keys=await q('#grid button').evaluateAll(btn=>btn.map(b=>b.title));
    for(let i=0;i<34;i++) assert.equal(keys[i],'https://p3-aio.ecombdimg.com/obj/ecom-shop-material/png_m_HASH'+(i+1)+'_sx_123456_www1000-1336');
    if (!process.env.NO_ARTIFACTS) await p.screenshot({path:path.join(__dirname,channel+'-34.png')});
    await p.evaluate(()=>document.querySelector('.styles_previewInstanceImgSortableList__b img').src='https://p3-aio.ecombdimg.com/ecom-shop-material/png_m_DIFFERENT_sx_123456_www1000-1336~tplv-demo.image');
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
    // 隔离世界回归（v0.3.7）：乔思伯官方旗舰店配对码绑定后自动触发 lookup（6000ms）并完成回传。
    await click('#close');
    await p.evaluate(()=>{
      const user=document.querySelector('.index_userName__abc');
      user.title='乔思伯官方旗舰店';user.textContent='乔思伯官方旗舰店';
      document.querySelector('.style_root__a').hidden=false;
      document.querySelector('.styles_previewInstanceImgSortableList__b').hidden=true;
    });
    await iso(`
      var confirmMsg='', lookupTimeout=0, lookupCount=0, ingestShop='';
      prompt=()=> '23456:'+'c'.repeat(64);
      confirm=m=>{confirmMsg=m;return true;};
      GM_xmlhttpRequest=o=>{
        if(o.url.includes('/bridge/handshake/')) return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
          ok:true,protocolVersion:2,workbench:{appVersion:'0.2.94'},
          account:{uid:'u_jonsbo',displayName:'乔思伯专员',writableShops:['jonsbo']},
          acceptedSchemas:['doudian.detail-map.v1'],minScriptVersions:{'doudian.detail-map':'0.3.7'}
        })}),0);
        if(o.url.endsWith('/bridge/lookup')){
          lookupCount++; lookupTimeout=o.timeout;
          const req=JSON.parse(o.data);
          return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
            ok:true,status:'unique',productName:'乔思伯隔离测试主机',spu:req.payload.spu,counts:[15,0],
            configs:Array.from({length:15},(_,i)=>({id:'j'+i,number:i+1,name:'配置'+(i+1),versionIndex:0,hasSku:true})),
            autoSkippedConfigIds:[],savedMap:{exists:false}
          })}),0);
        }
        if(o.url.includes('/bridge/ingest/')){
          const req=JSON.parse(o.data);
          ingestShop=req.payload.shop;
          return setTimeout(()=>o.onload({status:200,responseText:JSON.stringify({
            ok:true,status:'saved',matchedProductName:'乔思伯隔离测试主机',shopName:req.payload.shop,
            configCount:15,imageCount:req.payload.detail.length,accountDisplayName:'乔思伯专员',workbenchVersion:'0.2.94'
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
    assert.match(await iso('confirmMsg'),/v0\.3\.7/);
    assert.match(await q('#sync-info').innerText(),/已同步 · 乔思伯隔离测试主机 · 参与 15 套/);
    await click('#grid button:nth-child(8)');
    await click('#send');
    await p.waitForFunction(()=>document.querySelector('#dd-detail-map-trial-020').shadowRoot.getElementById('note').textContent.includes('已保存'));
    assert.equal(await iso('ingestShop'),'乔思伯官方旗舰店');
    assert.match(await note(),/已保存 · 乔思伯隔离测试主机 · 乔思伯官方旗舰店 · 15 套 \/ 34 张 · 乔思伯专员 v0\.2\.94/);
    assert.deepEqual(errors,[]);
    console.log(channel,browser.version(),'PASS',JSON.stringify(samples));
  } finally { await browser.close(); }
}
(async()=>{for(const channel of ['chrome','msedge'])await run(channel)})();
