// ==UserScript==
// @name         抖店库存调整自动化
// @namespace    local.douyin.stock-zero
// @version      0.4.2
// @description  逐SPU预检和执行，失败项跳过后继续，支持库存清零、添加现货或预售，并汇总预检与执行失败项。
// @match        https://fxg.jinritemai.com/ffa/g/list*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function(){
"use strict";
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StockZeroCore=api;})(globalThis,()=>{
  'use strict';
  const normalize=value=>String(value).normalize('NFKC').replace(/[丨｜]/g,'|').replace(/[\s\u200b\ufeff]+/g,'').toLowerCase();
  function parse(text,{allowInvalid=false}={}){
    const table=[];let row=[],cell='',quoted=false;
    text=String(text).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else if(quoted||cell===''){quoted=!quoted;}else cell+=c;}
      else if(!quoted&&(c==='\t'||c==='\n')){row.push(cell);cell='';if(c==='\n'){table.push(row);row=[];}}
      else cell+=c;
    }
    if(quoted)throw Error('引号未闭合，请重新复制');
    row.push(cell);table.push(row);
    const out=[],seen=new Set();let mapping=null;
    const skipInvalid=(line,detail,values={})=>{
      if(!allowInvalid)throw Error(detail);
      out.push({spu:values.spu||'',skuId:values.skuId||'',name:values.name||'',line,status:'预检异常已跳过',error:detail,importError:true});
    };
    for(let i=0;i<table.length;i++){
      const cols=table[i].map(s=>s.trim());if(cols.every(s=>!s))continue;
      const headers=cols.map(normalize);
      if(!out.length&&headers.some(h=>['spu','商品id'].includes(h))){
        const index=aliases=>{const matches=headers.map((h,j)=>aliases.includes(h)?j:-1).filter(j=>j>=0);if(matches.length>1)throw Error('表头列重复');return matches[0]??-1;};
        mapping={spu:index(['spu','商品id']),sku:index(['sku','skuid']),name:index(['简称','sku名称'])};
        if(mapping.spu<0||mapping.name<0)throw Error('表头必须含 SPU、简称');continue;
      }
      if(!mapping&&![2,3].includes(cols.length)){skipInvalid(i+1,`第 ${i+1} 行需两列 SPU、简称，或三列 SPU、SKU、简称`,{spu:cols[0]||'',skuId:cols[1]||'',name:cols[2]||''});continue;}
      const m=mapping||{spu:0,sku:cols.length===3?1:-1,name:cols.length===3?2:1};
      const spu=(cols[m.spu]||'').replace(/^'/,'');const name=cols[m.name]||'';const skuId=m.sku<0?'':(cols[m.sku]||'').replace(/^'/,'');
      if(!/^[1-9]\d{14,19}$/.test(spu)){skipInvalid(i+1,`第 ${i+1} 行商品 ID 无效，请使用文本格式的完整数字`,{spu,name,skuId});continue;}
      if(!normalize(name)){skipInvalid(i+1,`第 ${i+1} 行简称为空`,{spu,name,skuId});continue;}
      const key=spu+'\t'+skuId+'\t'+normalize(name);if(seen.has(key))continue;seen.add(key);out.push({spu,skuId,name,line:i+1});
    }
    if(!out.length)throw Error('请粘贴 SPU、SKU、简称，或 SPU、简称两列');return out;
  }
  function match(requested,skus){
    const ids=new Set();for(const sku of skus){if(!/^[1-9]\d{9,19}$/.test(sku.skuId)||ids.has(sku.skuId))throw Error('页面 SKU ID 缺失或重复');ids.add(sku.skuId);}
    const results=requested.map(r=>{
      const byId=r.skuId?skus.filter(s=>s.skuId===r.skuId):[];
      const found=byId.length?byId:skus.filter(s=>normalize(s.name)===normalize(r.name));
      if(found.length!==1)return {...r,inputSkuId:r.skuId||'',skuId:'',status:found.length?'歧义':'未匹配',error:found.length?'SKU ID 未命中，简称对应多个 SKU，已跳过':'SKU ID 和简称均未命中，已跳过',candidates:found.map(s=>s.skuId)};
      return {...r,inputSkuId:r.skuId||'',skuId:found[0].skuId,pageName:found[0].name,status:'匹配',matchMethod:byId.length?'SPU + SKU ID':'SPU + 简称',nameDifferent:normalize(found[0].name)!==normalize(r.name),candidates:[found[0].skuId]};
    });
    const matched=new Set();for(const r of results)if(r.status==='匹配'){if(matched.has(r.skuId))r.status='重复目标已合并';else matched.add(r.skuId);}return results;
  }
  return {normalize,parse,match};
});

(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StockZeroAdapter=api;})(globalThis,()=>{
  'use strict';
  const text=e=>(e?.innerText??e?.textContent??'').trim();
  const compact=s=>s.replace(/\s/g,'');
  const number=s=>{if(!/^\d+$/.test(s))throw Error('库存不是有效整数');const n=Number(s);if(!Number.isSafeInteger(n)||n>10000000)throw Error('库存超出支持范围');return n;};
  function fields(root,spu){
    const body=text(root);if(body.match(/商品ID\s*[:：]\s*(\d+)/)?.[1]!==spu)throw Error('库存窗口商品 ID 不符');
    if(!/库存类型\s*[:：]\s*普通库存/.test(body))throw Error('仅支持普通库存');
    if(root.querySelector('[class*="virtual"], [class*="pagination"]'))throw Error('分页或虚拟表格需额外适配，当前 SPU 已跳过');
    const tables=[...root.querySelectorAll('.optimus_fems-table')].filter(e=>text(e).includes('SKU信息'));
    if(tables.length!==1)throw Error('无法唯一定位 SKU 库存表');
    const table=tables[0],heads=[...table.querySelectorAll('th')].map(e=>compact(text(e)));
    const plainSpot=heads.includes('当前库存')&&heads.includes('库存增减')&&!heads.some(h=>h.includes('预售'));
    const stockCols=heads.map((h,i)=>(['改后现货库存','现货库存'].includes(h)||(plainSpot&&h==='改后库存'))?i:-1).filter(i=>i>=0);
    const stockCol=stockCols[0],preCol=heads.indexOf('预售库存'),occupiedCol=heads.indexOf('占用库存');
    if(stockCols.length!==1||occupiedCol<0||heads[0]!=='SKU信息')throw Error('无法唯一识别现货库存列，请使用现货或现货预售分列布局');
    if(heads.filter(h=>h.includes('预售')).some(h=>h!=='预售库存')||heads.filter(h=>h==='预售库存').length>1)throw Error('存在未识别或重复的预售库存列');
    const rows=[];
    for(const tr of table.querySelectorAll('tbody tr')){
      const cells=[...tr.children].filter(e=>e.tagName==='TD');if(!cells.length)continue;
      const first=text(cells[0]);if(!first.includes('SKU ID')){if(tr.querySelector('input'))throw Error('存在无法读取 SKU ID 的库存行');continue;}
      const skuId=first.match(/SKU ID\s*[:：]\s*(\d+)/)?.[1];
      if(!skuId||!/^\d{10,20}$/.test(skuId))throw Error('真实 SKU ID 读取失败');
      const name=text(cells[0].querySelector('[class*="skuName-"]'));
      if(!name)throw Error('SKU 名称读取失败');
      if(cells.length!==heads.length)throw Error('SKU 列数不一致');
      const stock=[...cells[stockCol].querySelectorAll('input')];
      const presale=preCol<0?[]:[...cells[preCol].querySelectorAll('input')];
      const labels=preCol<0?[]:(text(cells[preCol]).match(/\d+\s*天内/g)||[]);
      if(stock.length!==1||labels.length!==presale.length)throw Error('库存输入框与预售档位不一致');
      if(new Set(labels.map(compact)).size!==labels.length)throw Error('预售档位重复');
      const occupied=text(cells[occupiedCol]);if(occupied!=='-'&&occupied!=='0')throw Error('存在占用库存，需在后台人工处理');
      const inputs=[...stock,...presale];if(inputs.some(e=>e.disabled||e.readOnly))throw Error('存在不可编辑的库存字段');
      rows.push({skuId,name,tr,stock:stock[0],current:plainSpot?number(text(cells[heads.indexOf('当前库存')])):null,presale:presale.map((input,i)=>({label:compact(labels[i]),input})),delta:tr.querySelector('input[data-kora="库存增减-输入框"]')});
    }
    if(!rows.length||new Set(rows.map(r=>r.skuId)).size!==rows.length)throw Error('SKU 列表为空或 ID 重复');
    return rows;
  }
  function read(root,spu,{staged=false}={}){
    const totalMatch=text(root).match(/商品总库存\s*[:：]\s*([\d,]+)/);
    if(!totalMatch)throw Error('无法读取商品总库存');const total=number(totalMatch[1].replace(/,/g,''));
    const rows=fields(root,spu).map(r=>{
      if(!staged&&r.current!==null&&r.current!==number(r.stock.value))throw Error('当前库存与改后库存不一致，存在未保存修改');
      if(!staged&&r.delta?.value&&number(r.delta.value)!==0)throw Error('库存窗口存在未保存改动，请先自行保存或取消');
      return {skuId:r.skuId,name:r.name,stock:number(r.stock.value),presale:r.presale.map(p=>({label:p.label,value:number(p.input.value)}))};
    });
    const sum=rows.reduce((n,r)=>n+r.stock+r.presale.reduce((v,p)=>v+p.value,0),0);
    if(!staged&&sum!==total)throw Error(`库存明细合计 ${sum} 与商品总库存 ${total} 不符，当前 SPU 已跳过`);
    return {spu,total,rows};
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function assertSame(before,after){if(!same(before.rows,after.rows))throw Error('库存或 SKU 已变化，请重新预检');}
  function assertZero(before,after,ids){
    const targets=new Set(ids);if(before.rows.length!==after.rows.length)throw Error('SKU 数量发生变化');
    for(const row of before.rows){const current=after.rows.find(r=>r.skuId===row.skuId);const expected=targets.has(row.skuId)?{...row,stock:0,presale:row.presale.map(p=>({...p,value:0}))}:row;if(!same(expected,current))throw Error(`SKU ${row.skuId} 写入或回读不符，当前 SPU 已跳过`);}
  }
  function setInput(input,value){
    const win=input.ownerDocument.defaultView;
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(input,String(value));
    input.dispatchEvent(new win.Event('input',{bubbles:true}));input.dispatchEvent(new win.Event('change',{bubbles:true}));input.dispatchEvent(new win.FocusEvent('blur',{bubbles:true}));
  }
  async function zero(root,spu,ids,before,guard=()=>{}){
    guard();assertSame(before,read(root,spu));
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!before.rows.some(r=>r.skuId===id)))throw Error('目标 SKU ID 无效');
    for(const id of ids){
      const original=fields(root,spu).find(r=>r.skuId===id);const count=original.presale.length;
      for(let i=0;i<=count;i++){
        guard();const row=fields(root,spu).find(r=>r.skuId===id);if(!row||row.presale.length!==count||row.name!==original.name)throw Error('写入期间 SKU 结构变化');
        const input=i===0?row.stock:row.presale[i-1].input;
        if(input.value!=='0'){setInput(input,0);await new Promise(resolve=>setTimeout(resolve,50));}
      }
    }
    guard();assertZero(before,read(root,spu,{staged:true}),ids);
  }
  function longestPresale(row){
    if(!row.presale.length)throw Error('无预售档位');
    const days=row.presale.map(p=>{const m=p.label.match(/^([1-9]\d*)天内$/);if(!m||!Number.isSafeInteger(Number(m[1])))throw Error('无法识别预售天数');return Number(m[1]);});
    if(new Set(days).size!==days.length)throw Error('预售天数重复');
    return row.presale[days.indexOf(Math.max(...days))];
  }
  function addition(before,targets){
    if(!targets.length||new Set(targets.map(t=>t.skuId)).size!==targets.length)throw Error('添加库存目标重复或为空');
    const expected=JSON.parse(JSON.stringify(before));
    for(const t of targets){const row=expected.rows.find(r=>r.skuId===t.skuId);if(!row)throw Error('目标 SKU ID 无效');const q=number(String(t.quantity));if(q<=0)throw Error('增加数量必须为正整数');if(t.presale){const p=longestPresale(row);if(p.label!==t.presale)throw Error('预售档位已变化，请重新预检');p.value=number(String(p.value+q));}else row.stock=number(String(row.stock+q));}
    expected.total=number(String(expected.rows.reduce((n,r)=>n+r.stock+r.presale.reduce((s,p)=>s+p.value,0),0)));return expected;
  }
  function assertAdded(before,after,targets){assertSame(addition(before,targets),after);}
  async function add(root,spu,targets,before,guard=()=>{}){
    guard();assertSame(before,read(root,spu));const expected=addition(before,targets);
    for(const t of targets){guard();const row=fields(root,spu).find(r=>r.skuId===t.skuId);const original=before.rows.find(r=>r.skuId===t.skuId);if(!row||row.name!==original.name)throw Error('写入期间 SKU 结构变化');const result=expected.rows.find(r=>r.skuId===t.skuId);const field=t.presale?row.presale.find(p=>p.label===t.presale)?.input:row.stock;if(!field)throw Error('预售档位已变化');setInput(field,t.presale?result.presale.find(p=>p.label===t.presale).value:result.stock);await new Promise(resolve=>setTimeout(resolve,50));}
    guard();assertAdded(before,read(root,spu,{staged:true}),targets);
  }
  return {text,read,zero,add,longestPresale,addition,assertAdded,assertSame,assertZero,setInput};
});

(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./core.js'),require('./adapter.js'));else root.StockZeroRunner=factory(root.StockZeroCore,root.StockZeroAdapter);})(globalThis,(C,A)=>{
  'use strict';
  class BatchStop extends Error{}
  const verifiedStatuses=['已验证清零','已验证添加'];
  class Runner{
    constructor(port,onUpdate=()=>{}){this.port=port;this.onUpdate=onUpdate;this.groups=[];this.results=[];this.stopped=false;this.ready=false;this.log=[];this.summary=this.summarize();}
    emit(message){this.log.push({time:new Date().toISOString(),message});this.onUpdate(this,message);}
    stop(){this.stopped=true;this.ready=false;this.emit('已请求停止；已提交的保存需回读核实');}
    guard(){if(this.stopped)throw new BatchStop('任务已停止');if(this.port.shop()!==this.shopName)throw new BatchStop('当前店铺已改变，停止操作');}
    failureGroups(stage){
      const groups=new Map();
      for(const result of this.results.filter(r=>r.stage===stage)){
        const spu=result.spu||`未识别 SPU（第 ${result.line} 行）`;
        if(!groups.has(spu))groups.set(spu,{spu,reasons:[]});
        const reason=result.error||result.status;
        if(reason&&!groups.get(spu).reasons.includes(reason))groups.get(spu).reasons.push(reason);
      }
      return [...groups.values()];
    }
    summarize(){
      const count=fn=>this.results.filter(fn).length;
      const pending=count(r=>r.status==='匹配'),verified=count(r=>verifiedStatuses.includes(r.status));
      const unchanged=count(r=>r.status==='原库存已为零'),needsVerification=count(r=>r.status==='保存结果待核实');
      return this.summary={total:this.results.length,pending,verified,unchanged,needsVerification,skipped:Math.max(0,this.results.length-pending-verified-unchanged-needsVerification),preflightFailedSpus:this.failureGroups('preflight'),executionFailedSpus:this.failureGroups('execution')};
    }
    summaryText(prefix='汇总'){
      const s=this.summarize();
      return `${prefix}：共 ${s.total} 条；待执行 ${s.pending}，已验证 ${s.verified}，原库存已为零 ${s.unchanged}，结果待核实 ${s.needsVerification}，异常或未匹配跳过 ${s.skipped}；预检失败 ${s.preflightFailedSpus.length} 个 SPU，执行失败 ${s.executionFailedSpus.length} 个 SPU`;
    }
    failureDetailsText(){
      const s=this.summarize();
      const format=(label,groups)=>groups.length?`${label}（${groups.length}）：\n${groups.map(x=>`${x.spu}：${x.reasons.join('；')}`).join('\n')}`:`${label}（0）：无`;
      return `${format('预检失败 SPU',s.preflightFailedSpus)}\n${format('执行失败 SPU',s.executionFailedSpus)}`;
    }
    async closeIfOpen(){
      try{await this.port.close();return true;}catch(error){this.emit(`关闭库存窗口失败：${error.message}`);return false;}
    }
    async prepare(input,{mode='zero',quantity}={}){
      this.ready=false;this.stopped=false;this.groups=[];this.results=[];this.shopName=this.port.shop();
      if(!['zero','add','presale'].includes(mode))throw Error('未知库存操作');this.mode=mode;
      if(mode!=='zero'&&(!/^[1-9]\d*$/.test(String(quantity))||!Number.isSafeInteger(Number(quantity))||Number(quantity)>10000000))throw Error('增加数量必须为 1～10000000 的整数');this.quantity=Number(quantity);
      if(!this.shopName)throw Error('未识别当前店铺');
      const parsed=C.parse(input,{allowInvalid:true});
      this.results.push(...parsed.filter(r=>r.importError).map(r=>({...r,shop:this.shopName,stage:'preflight'})));
      const requested=parsed.filter(r=>!r.importError);const map=new Map();for(const r of requested){if(!map.has(r.spu))map.set(r.spu,[]);map.get(r.spu).push(r);}
      for(const [spu,rows] of map){
        let closeNeeded=false;
        try{
          this.guard();this.emit(`正在预检 ${spu}`);await this.port.open(spu,()=>this.guard());closeNeeded=true;this.guard();
          const baseline=this.port.read(spu);const results=C.match(rows,baseline.rows).map(r=>({...r,shop:this.shopName,before:baseline.rows.find(s=>s.skuId===r.skuId)}));
          if(mode==='presale')for(const r of results)if(r.status==='匹配'){try{r.presale=A.longestPresale(r.before).label;}catch(error){r.status='预售不可用';r.error=error.message;}}
          for(const r of results)if(r.status!=='匹配')r.stage='preflight';
          if(mode!=='zero'&&results.some(r=>r.status==='匹配')){const expected=A.addition(baseline,results.filter(r=>r.status==='匹配').map(r=>({skuId:r.skuId,quantity:this.quantity,presale:r.presale})));for(const r of results)if(r.status==='匹配'){r.quantity=this.quantity;const target=expected.rows.find(s=>s.skuId===r.skuId);r.targetStock=r.presale?target.presale.find(p=>p.label===r.presale).value:target.stock;}}
          closeNeeded=false;await this.port.close();this.groups.push({spu,baseline,results});this.results.push(...results);this.emit(`已预检 ${spu}`);
        }catch(error){
          if(error instanceof BatchStop||error.batchFatal){if(closeNeeded)await this.closeIfOpen();throw error;}
          if(closeNeeded)await this.closeIfOpen();
          const skipped=rows.map(r=>({...r,inputSkuId:r.skuId||'',skuId:'',shop:this.shopName,stage:'preflight',status:'预检异常已跳过',error:error.message}));
          this.results.push(...skipped);this.summarize();this.emit(`${spu} 预检异常，已跳过：${error.message}`);
        }
      }
      this.guard();this.ready=true;this.emit(`${this.summaryText('预检完成')}；请审阅命中结果`);return this.results;
    }
    async execute(){
      this.guard();if(!this.ready)throw Error('请先重新预检');this.ready=false;
      if(!this.results.some(r=>r.status==='匹配'))throw Error('没有可执行的匹配项');
      for(const group of this.groups){
        const targets=group.results.filter(r=>r.status==='匹配');if(!targets.length)continue;
        let saveAttempted=false,closeNeeded=false;
        try{
          this.guard();this.emit(`正在核对 ${group.spu}`);await this.port.open(group.spu,()=>this.guard());closeNeeded=true;this.guard();
          const fresh=this.port.read(group.spu);A.assertSame(group.baseline,fresh);
          const adding=this.mode!=='zero';const changed=targets.filter(t=>adding||t.before.stock!==0||t.before.presale.some(p=>p.value!==0));
          for(const t of targets)if(!changed.includes(t))t.status='原库存已为零';
          if(!changed.length){closeNeeded=false;await this.port.close();this.emit(`${group.spu} 目标原库存已为零`);continue;}
          const ids=changed.map(t=>t.skuId);
          const additions=changed.map(t=>({skuId:t.skuId,quantity:t.quantity,presale:t.presale}));
          if(adding)await this.port.add(group.spu,additions,fresh,()=>this.guard());else await this.port.zero(group.spu,ids,fresh,()=>this.guard());this.guard();
          for(const t of changed)t.status='等待保存';this.emit(`正在保存 ${group.spu}`);
          saveAttempted=true;await this.port.save(()=>this.guard());closeNeeded=false;
          const remaining=fresh.rows.filter(r=>!ids.includes(r.skuId)).reduce((n,r)=>n+r.stock+r.presale.reduce((s,p)=>s+p.value,0),0);
          this.emit(`已提交保存，正在重新打开 ${group.spu} 核实库存；请勿重复添加`);
          this.guard();await this.port.open(group.spu,()=>this.guard(),{soldOutReadback:!adding&&remaining===0});closeNeeded=true;this.guard();
          const after=this.port.read(group.spu);if(adding)A.assertAdded(fresh,after,additions);else A.assertZero(fresh,after,ids);
          for(const t of changed){t.status=adding?'已验证添加':'已验证清零';t.after=after.rows.find(r=>r.skuId===t.skuId);t.verifiedAt=new Date().toISOString();}
          closeNeeded=false;await this.port.close();this.emit(`${group.spu} 已保存并回读验证`);
        }catch(error){
          if(closeNeeded)await this.closeIfOpen();
          for(const t of targets)if(![...verifiedStatuses,'原库存已为零'].includes(t.status)){
            t.stage='execution';t.status=saveAttempted?'保存结果待核实':'执行异常已跳过';t.error=error.message;
          }
          this.summarize();
          if(error instanceof BatchStop||error.batchFatal){this.emit(error.message);throw error;}
          this.emit(`${group.spu} 执行异常，已跳过：${error.message}`);
        }
      }
      this.emit(`执行完成。${this.summaryText('汇总')}`);
    }
  }
  return {Runner};
});


(function(root){
  'use strict';
  const A=root.StockZeroAdapter,visible=e=>!!e&&e.isConnected&&e.getClientRects().length>0;
  const txt=e=>A.text(e).replace(/\s/g,'');
  const buttons=(parent,name)=>[...parent.querySelectorAll('button')].filter(e=>visible(e)&&txt(e)===name.replace(/\s/g,''));
  const fatal=message=>{const error=Error(message);error.batchFatal=true;return error;};
  const one=(items,message,{fatal:isFatal=false}={})=>{if(items.length!==1)throw isFatal?fatal(message):Error(message);return items[0];};
  const click=e=>{if(!visible(e)||e.disabled||e.getAttribute('aria-disabled')==='true')throw Error('按钮不可用');e.click();};
  const pause=ms=>new Promise(r=>setTimeout(r,ms)),itemTimeout=12000;
  async function wait(fn,message,guard=()=>{},timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){guard();const result=fn();if(result)return result;await pause(200);}throw Error(message);}
  const drawers=()=>[...document.querySelectorAll('.auxo-drawer-open .auxo-drawer-body')].filter(visible);
  function stockRoot(){return one(drawers().filter(e=>/商品ID\s*[:：]/.test(A.text(e))&&e.querySelector('.optimus_fems-table')),'未找到唯一的库存编辑窗口');}
  function shop(){const names=[...document.querySelectorAll('[class*="index_userName__"]')].filter(visible).map(A.text);return names.length===1?names[0]:'';}
  const productTables=()=>[...document.querySelectorAll('table')].filter(t=>visible(t)&&!t.closest('.auxo-drawer-body')&&[...t.querySelectorAll('thead th')].some(h=>txt(h)==='总库存'));
  async function settleList(guard,spu){
    let previous=[],signature='',since=Date.now();
    return wait(()=>{
      const tables=productTables(),rows=tables.flatMap(t=>[...t.querySelectorAll('tr[data-row-key]')]).filter(visible);
      const loading=tables.some(t=>{
        const area=t.closest('.ecom-g-spin-nested-loading')||t.closest('.ecom-g-table-wrapper')||t;
        return t.getAttribute('aria-busy')==='true'||area.getAttribute('aria-busy')==='true'||[...area.querySelectorAll('.ecom-g-spin-spinning, [aria-busy="true"]')].some(visible);
      });
      const next=rows.map(r=>r.getAttribute('data-row-key')).join('\n');
      if(tables.length!==1||loading||next!==signature||rows.length!==previous.length||rows.some((r,i)=>r!==previous[i])){previous=rows;signature=next;since=Date.now();return false;}
      if(Date.now()-since<900)return false;
      if(!spu)return true;
      const found=rows.filter(r=>r.getAttribute('data-row-key')===spu&&A.text(r).includes(spu));return found.length===1?found[0]:false;
    },spu?`查询结果未稳定显示商品 ${spu}，已自动跳过；请检查店铺、商品状态和筛选条件`:'重置后的商品列表未稳定',guard,itemTimeout);
  }
  async function open(spu,guard,{soldOutReadback=false}={}){
    guard();if(drawers().length)throw fatal('请先自行关闭已有编辑窗口，再重新预检');
    const tabName=soldOutReadback?'已售罄':'售卖中';
    const targetTab=one([...document.querySelectorAll('[role="tab"]')].filter(e=>visible(e)&&txt(e)===tabName),`找不到商品“${tabName}”分类`,{fatal:true});
    if(targetTab.getAttribute('aria-selected')!=='true'){click(targetTab);await wait(()=>targetTab.getAttribute('aria-selected')==='true',`无法切换${tabName}商品`,guard,itemTimeout);await pause(500);}
    click(one(buttons(document,'重置'),'找不到唯一重置按钮',{fatal:true}));await settleList(guard);guard();
    const input=one([...document.querySelectorAll('input')].filter(e=>visible(e)&&e.placeholder==='请输入商品名称/商品ID/商家编码，多条可用逗号隔开'),'找不到商品搜索框',{fatal:true});
    A.setInput(input,spu);await pause(100);guard();click(one(buttons(document,'查询'),'找不到唯一查询按钮',{fatal:true}));
    const row=await settleList(guard,spu);
    guard();
    if(targetTab.getAttribute('aria-selected')!=='true')throw fatal('商品分类已变化，请重新预检');
    const headers=[...row.closest('table').querySelectorAll('thead th')];
    const stockIndex=headers.findIndex(e=>txt(e)==='总库存');
    const stockCell=stockIndex>=0?row.cells[stockIndex]:null;
    if(!stockCell)throw Error('无法定位该商品的总库存列');
    const icon=one([...stockCell.querySelectorAll('[data-kora="修改库存"]')],'该商品总库存列无唯一编辑入口');click(icon.closest('a')||icon);
    await wait(()=>drawers().length,'库存窗口未打开，可能商品列表刷新或编辑入口未响应；已自动跳过，未重试',guard,itemTimeout);
    await wait(()=>drawers().find(e=>A.text(e).match(/商品ID\s*[:：]\s*(\d+)/)?.[1]===spu&&e.querySelector('tbody tr [class*="skuName-"]')),'库存窗口已打开，但商品 ID 或 SKU 数据未就绪，已自动跳过',guard,itemTimeout);
    await pause(350);guard();
  }
  async function close(){const drawer=stockRoot();click(one(buttons(drawer,'取消'),'找不到取消按钮'));await wait(()=>!visible(drawer),'库存窗口未关闭');}
  async function save(guard){
    guard();const drawer=stockRoot();const button=one(buttons(drawer,'保存'),'找不到保存按钮');
    click(button);
    await wait(()=>!visible(drawer),'保存结果未知：窗口未关闭，请人工核实，勿重复提交',()=>{},25000);
  }
  root.StockZeroBrowser={shop,open,read:spu=>A.read(stockRoot(),spu),close,zero:(spu,ids,before,guard)=>A.zero(stockRoot(),spu,ids,before,guard),add:(spu,targets,before,guard)=>A.add(stockRoot(),spu,targets,before,guard),save};
})(globalThis);

(function(root){
  'use strict';
  if(document.getElementById('stock-zero-host'))return;
  const host=document.createElement('div');host.id='stock-zero-host';document.body.append(host);const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=`<style>
    .inventory-options{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin:12px 0}.inventory-options label{margin:0;display:flex;flex-direction:column;gap:6px}.inventory-options select,.inventory-options input{font:inherit;line-height:1.5;height:40px;border:1px solid #c4d2e4;border-radius:6px;padding:8px 12px;transition:border-color .15s,box-shadow .15s}.inventory-options select{min-width:166px;background:#245cb3;color:#fff;border-color:#245cb3;cursor:pointer}.inventory-options select:hover{background:#1d4e99}.inventory-options option{background:#fff;color:#24344a}.inventory-options input{width:176px;max-width:100%;background:#fff;color:#24344a;font-weight:normal}.inventory-options input::placeholder{color:#8c9bb0}.inventory-options input:hover{border-color:#245cb3}.inventory-options select:focus-visible,.inventory-options input:focus-visible{outline:0;box-shadow:0 0 0 3px #245cb326;border-color:#245cb3}.inventory-options select:disabled,.inventory-options input:disabled{opacity:.45;cursor:not-allowed}
    :host{all:initial;font:14px/1.5 "Microsoft YaHei",sans-serif;color:#24344a}
    *{box-sizing:border-box}button,textarea{font:inherit}button{cursor:pointer;border:1px solid #c4d2e4;background:#fff;border-radius:6px;padding:8px 12px;color:#24344a}button:hover{background:#edf4fc}button:disabled{opacity:.45;cursor:not-allowed}
    #launch{position:fixed;left:22px;bottom:26px;z-index:2147483646;background:#245cb3;color:white;border:0;box-shadow:0 3px 14px #0002}
    #panel{position:fixed;left:20px;top:80px;width:min(760px,calc(100vw - 40px));max-height:calc(100vh - 110px);overflow:auto;z-index:2147483646;background:#f5f8fc;border:1px solid #b7cbe4;border-radius:10px;box-shadow:0 12px 48px #183a6638;padding:20px}
    [hidden]{display:none!important}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}h2{margin:0;font-size:20px;color:#183e76}p{margin:8px 0;color:#53627a}label{display:block;font-weight:bold;margin:12px 0 6px}textarea{width:100%;min-height:116px;resize:vertical;padding:10px;border:1px solid #aebed3;border-radius:6px;background:white;font-family:Consolas,"Microsoft YaHei",monospace;font-size:13px}button.primary{background:#245cb3;color:#fff;border-color:#245cb3}button.danger{background:#a63c29;color:#fff;border-color:#a63c29}.actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.status{border-left:3px solid #245cb3;padding:8px 12px;background:#eaf1fb;white-space:pre-wrap}.summary{font-weight:bold;margin:12px 0}.failures{white-space:pre-wrap;margin:0 0 12px;padding:10px 12px;background:#fff7e8;border:1px solid #ead4a6;border-radius:6px;color:#744b12;font-size:12px}.table{max-height:290px;overflow:auto;border:1px solid #d0dbe9;background:white}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:9px 8px;text-align:left;border-bottom:1px solid #e1e7ef;vertical-align:top}th{position:sticky;top:0;background:#eaf0f8;white-space:nowrap}td:first-child{font-family:Consolas,monospace}small{color:#607289;display:block;word-break:break-all}.ok{color:#176645}.error{color:#a63c29}#consentLabel{font-weight:normal;display:flex;gap:8px;align-items:flex-start}#consent{margin-top:4px}
  </style><button id="launch">库存调整自动化</button><section id="panel" hidden aria-label="库存调整自动化"><header><h2>库存调整自动化</h2><button id="collapse">收起</button></header><p>同一商品内优先匹配 SKU ID，未命中再匹配完整简称，两者均未命中则跳过，可清零库存、添加现货库存，或向最长天数的预售档位增加库存。</p><div class="inventory-options"><label for="mode">操作模式<select id="mode"><option value="zero">库存清零</option><option value="add">添加现货库存</option><option value="presale">添加预售库存（最长天数）</option></select></label><label id="quantityLabel" hidden>每个 SKU 增加数量 <input id="quantity" type="number" min="1" step="1" placeholder="例如 5"></label></div><label for="input">粘贴 Excel：SPU · SKU · 简称（兼容 SPU · 简称两列）</label><textarea id="input" spellcheck="false" placeholder="SPU&#9;SKU&#9;简称&#10;完整商品ID&#9;完整SKU ID&#9;完整SKU名称"></textarea><p>SPU、SKU 使用文本格式。SKU 命中时以 ID 为准；简称回退须唯一。相同目标只执行一次；预检通过的 SPU 可继续执行，预检失败和实行失败的 SPU 会分别汇总。</p><div class="actions"><button id="preview" class="primary">预检匹配</button><button id="stop" disabled>停止</button><button id="export" disabled>导出结果</button><button id="clear" type="button">清空数据</button></div><div id="status" class="status" role="status" aria-live="polite">请在目标店铺的商品管理页面开始。</div><div id="summary" class="summary"></div><div id="failures" class="failures" hidden></div><div class="table" hidden id="tableWrap"><table><thead><tr><th>SPU / SKU ID</th><th>简称 / 页面名称</th><th>库存变化</th><th>状态</th></tr></thead><tbody id="results"></tbody></table></div><label id="consentLabel"><input type="checkbox" id="consent" disabled><span>已核对店铺和命中 SKU，清零这些 SKU 的现货及预售库存，异常项跳过。</span></label><button id="execute" class="danger" disabled>执行清零并保存</button><p>停止后不再提交后续商品。若已提交保存，需核实结果后再重新预检。</p></section>`;
  const $=id=>shadow.getElementById(id);let runner=null,busy=false;
  function render(message){
    const presale=$('mode').value==='presale',adding=$('mode').value!=='zero';$('mode').disabled=busy;$('quantity').disabled=busy;$('quantityLabel').hidden=!adding;
    $('execute').textContent=adding?'执行添加并保存':'执行清零并保存';
    $('consentLabel').querySelector('span').textContent=presale?'已核对店铺、命中 SKU、最长预售天数及增加数量，仅增加该预售档位库存，异常项跳过。':adding?'已核对店铺、命中 SKU 和增加数量，仅增加现货库存，异常项跳过。':'已核对店铺和命中 SKU，清零这些 SKU 的现货及预售库存，异常项跳过。';
    if(message)$('status').textContent=message;
    const results=runner?.results||[];const matches=results.filter(r=>r.status==='匹配').length;
    $('preview').disabled=busy;$('input').disabled=busy;$('stop').disabled=!busy;$('export').disabled=!results.length;
    $('clear').disabled=busy;
    $('consent').disabled=busy||!runner?.ready||!matches;$('execute').disabled=busy||!runner?.ready||!matches||!$('consent').checked;
    $('tableWrap').hidden=!results.length;$('summary').textContent=runner?`${runner.shopName||'未识别店铺'} · ${runner.summaryText('进度')}`:'';
    const failures=runner?.failureDetailsText()||'';$('failures').textContent=failures;$('failures').hidden=!failures;
    $('results').replaceChildren();
    for(const item of results){const tr=document.createElement('tr');
      const id=document.createElement('td');id.textContent=item.spu;const sub=document.createElement('small');sub.textContent=item.skuId||'无唯一 SKU';id.append(sub);
      const name=document.createElement('td');name.textContent=item.name;const page=document.createElement('small');page.textContent=item.pageName||'';name.append(page);
      const method=document.createElement('small');method.textContent=[item.inputSkuId?'输入 SKU：'+item.inputSkuId:'',item.matchMethod,item.nameDifferent?'简称不同，按 SKU ID 命中':''].filter(Boolean).join('；');name.append(method);
      const stock=document.createElement('td');const row=item.after||item.before;stock.textContent=row?`现货 ${row.stock}；${row.presale.map(p=>p.label+' '+p.value).join('；')||'无预售档'}`:'—';
      if(item.quantity){const change=document.createElement('small');change.textContent=item.presale?`预售 ${item.presale} ${item.before.presale.find(p=>p.label===item.presale).value} + ${item.quantity} → ${item.targetStock}；现货及其他档位不变`:`现货 ${item.before.stock} + ${item.quantity} → ${item.targetStock}；预售不变`;stock.append(change);}
      const state=document.createElement('td');state.textContent=item.status;state.className=['匹配','已验证清零','已验证添加','原库存已为零'].includes(item.status)?'ok':'error';if(item.error){const detail=document.createElement('small');detail.textContent=item.error;state.append(detail);}tr.append(id,name,stock,state);$('results').append(tr);
    }
  }
  $('launch').onclick=()=>{$('panel').hidden=!$('panel').hidden;};$('collapse').onclick=()=>{$('panel').hidden=true;};
  $('input').oninput=()=>{if(runner)runner.ready=false;$('consent').checked=false;render('输入已变化，请重新预检');};
  $('mode').onchange=$('quantity').oninput=$('input').oninput;
  $('consent').onchange=()=>render();
  $('clear').onclick=()=>{if(busy)return;if(runner)runner.ready=false;runner=null;$('input').value='';$('consent').checked=false;render('已清空粘贴数据，请粘贴新数据后重新预检。');$('input').focus();};
  $('stop').onclick=()=>{runner?.stop();$('consent').checked=false;render();};
  async function task(fn){if(busy)return;busy=true;render();try{await fn();}catch(error){if(runner)runner.ready=false;$('status').textContent=`已停止：${error.message}\n如窗口中已有填写内容，请自行核对后保存或取消。`;}finally{busy=false;render();}}
  $('preview').onclick=()=>task(async()=>{$('consent').checked=false;runner=new root.StockZeroRunner.Runner(root.StockZeroBrowser,(_r,message)=>render(message));await runner.prepare($('input').value,{mode:$('mode').value,quantity:$('quantity').value});});
  $('execute').onclick=()=>task(async()=>{if(!$('consent').checked)throw Error('请先核对预览');await runner.execute();$('consent').checked=false;});
  $('export').onclick=()=>{const blob=new Blob([JSON.stringify({version:'0.4.2',exportedAt:new Date().toISOString(),shop:runner.shopName,mode:runner.mode,quantity:runner.quantity,summary:runner.summarize(),results:runner.results,log:runner.log},null,2)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`库存调整结果_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
})(globalThis);






})();
