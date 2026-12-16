const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {fixture}=require('./fixture.cjs');
test('同 ID 行被重建后重新等待稳定，不在表格自身加载时点击旧入口',async()=>{
 const f=fixture({count:1}),w=f.d.window,d=w.document,spu='3795722043610234968';let settled=false,clickedEarly=false;
 try{
  f.root.remove();w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
  d.body.innerHTML=`<div class="index_userName__test">测试店</div><button role="tab" aria-selected="true">售卖中</button><button id="reset">重置</button><input placeholder="请输入商品名称/商品ID/商家编码，多条可用逗号隔开"><button id="query">查询</button><div class="ecom-g-table-wrapper"><table><thead><tr><th>商品信息</th><th>价格</th></tr></thead><tbody><tr data-row-key="${spu}"><td>ID：${spu}</td><td><a><span data-kora="修改价格"></span></a></td></tr></tbody></table></div>`;
  const open=()=>{clickedEarly=!settled;d.body.append(f.root);};d.querySelector('a').onclick=open;
  d.getElementById('query').onclick=()=>{
   w.setTimeout(()=>{const row=d.querySelector('tbody tr'),next=row.cloneNode(true);row.replaceWith(next);next.querySelector('a').onclick=open;d.querySelector('table').setAttribute('aria-busy','true');},700);
   w.setTimeout(()=>{settled=true;d.querySelector('table').removeAttribute('aria-busy');},1300);
  };
  w.PriceAdjustAdapter={text:e=>(e.textContent||'').trim(),setInput:(e,v)=>e.value=v};w.eval(fs.readFileSync(path.join(__dirname,'../src/browser.js'),'utf8'));
  await w.PriceAdjustBrowser.open(spu);assert.equal(clickedEarly,false);
 }finally{w.close();}
});
test('同商品行重建可继续；商品消失、店铺改变或弹窗替换仍停止',async()=>{
 const f=fixture({count:1}),w=f.d.window,d=w.document,spu='3795722043610234968';
 try{
  f.root.remove();w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
  d.body.innerHTML=`<div class="index_userName__test">测试店</div><button role="tab" aria-selected="true">售卖中</button><button>重置</button><input placeholder="请输入商品名称/商品ID/商家编码，多条可用逗号隔开"><button>查询</button><table><thead><tr><th>商品信息</th><th>价格</th></tr></thead><tbody><tr data-row-key="${spu}"><td>ID：${spu}</td><td><a><span data-kora="修改价格"></span></a></td></tr></tbody></table>`;
  d.querySelector('a').onclick=()=>d.body.append(f.root);
  w.PriceAdjustAdapter={text:e=>(e.textContent||'').trim(),setInput:(e,v)=>{e.value=v;},scan:async(m,guard)=>{guard();return [];}};
  w.eval(fs.readFileSync(path.join(__dirname,'../src/browser.js'),'utf8'));
  const port=w.PriceAdjustBrowser;await port.open(spu);
  let row=d.querySelector('tbody tr');const replacement=row.cloneNode(true);row.replaceWith(replacement);
  await assert.doesNotReject(()=>port.read(spu));
  replacement.remove();await assert.rejects(()=>port.read(spu),/商品列表已刷新/);
  d.querySelector('tbody').append(replacement);
  const shop=d.querySelector('[class*=index_userName]');shop.textContent='另一店';await assert.rejects(()=>port.read(spu),/店铺已变化/);shop.textContent='测试店';
  f.root.replaceWith(f.root.cloneNode(true));await assert.rejects(()=>port.read(spu),/价格窗口已关闭或替换/);
 }finally{w.close();}
});
test('商品动态文字和无关区域加载不阻塞重置，但列表自身加载仍等待',async()=>{
 const f=fixture({count:1}),w=f.d.window,d=w.document,spu='3795722043610234968';let timer;
 try{
  f.root.remove();w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
  d.body.innerHTML=`<div class="index_userName__test">测试店</div><button role="tab" aria-selected="true">售卖中</button><button>重置</button><input placeholder="请输入商品名称/商品ID/商家编码，多条可用逗号隔开"><button>查询</button><div class="ecom-g-spin-spinning">无关区域加载</div><div class="ecom-g-table-wrapper"><span id="listBusy" class="ecom-g-spin-spinning"></span><table><thead><tr><th>商品信息</th><th>价格</th></tr></thead><tbody><tr data-row-key="${spu}"><td>ID：${spu}<span id="dynamic"></span></td><td><a><span data-kora="修改价格"></span></a></td></tr></tbody></table></div>`;
  let loading=true,queries=0;d.querySelector('a').onclick=()=>d.body.append(f.root);
  [...d.querySelectorAll('button')].find(b=>b.textContent==='查询').onclick=()=>{assert.equal(loading,false);queries++;};
  timer=w.setInterval(()=>{d.getElementById('dynamic').textContent=String(Date.now());},40);
  w.setTimeout(()=>{d.getElementById('listBusy').remove();loading=false;},350);
  w.PriceAdjustAdapter={text:e=>(e.textContent||'').trim(),setInput:(e,v)=>e.value=v};
  w.eval(fs.readFileSync(path.join(__dirname,'../src/browser.js'),'utf8'));
  const steps=[];await w.PriceAdjustBrowser.open(spu,()=>{},step=>steps.push(step));assert.equal(queries,1);assert.equal(steps.length,3);
 }finally{w.clearInterval(timer);w.close();}
});
