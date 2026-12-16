// ==UserScript==
// @name         抖店标价调整自动化
// @namespace    local.douyin.price-adjust
// @version      0.2.5
// @description  按SPU和真实SKU ID精确改价，异常SPU单独跳过，完成后汇总预检及执行失败。
// @match        https://fxg.jinritemai.com/ffa/g/list*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function(){
"use strict";
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PriceAdjustCore=factory();})(globalThis,()=>{
  'use strict';
  const normalize=s=>String(s).normalize('NFKC').replace(/[丨｜]/g,'|').replace(/[\s\u200b\ufeff]+/g,'').toLowerCase();
  function money(value){const s=String(value).trim();if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error('标价必须为正数，最多两位小数');const [whole,fraction='']=s.split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!Number.isSafeInteger(cents)||cents<=0||cents>999999999)throw Error('标价超出支持范围（0.01～9999999.99）');return cents;}
  const format=cents=>(cents/100).toFixed(2);
  function tsv(text){const rows=[];let row=[],cell='',quoted=false;const s=String(text).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted&&s[i+1]==='"'){cell+='"';i++;}else if(quoted||cell==='')quoted=!quoted;else cell+=c;}else if(!quoted&&(c==='\t'||c==='\n')){row.push(cell.trim());cell='';if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[];}}else cell+=c;}if(quoted)throw Error('引号未闭合');row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows;}
  function parse(text,{skipInvalidIds=false,skipInvalidRows=false,allowSkuFallback=false}={}){
    const clean=value=>String(value).replace(/&#(?:x([0-9a-f]+)|(\d+));/gi,(all,hex,dec)=>{const n=parseInt(hex||dec,hex?16:10);return n<=0x10ffff?String.fromCodePoint(n):all;}).replace(/&nbsp;/gi,' ').trim().replace(/^\*\*([\s\S]*)\*\*$/,'$1').trim();
    const input=String(text).trim();
    const table=(input.startsWith('|')?input.split(/\r?\n/).filter(l=>l.trim()).map(l=>l.trim().replace(/^\|/,'').replace(/\|$/,'').split(/(?<!\\)\|/).map(c=>c.replace(/\\\|/g,'|'))):tsv(text)).map(row=>row.map(clean)).filter(row=>row.some(Boolean)&&!row.every(c=>!c||/^:?-+:?$/.test(c))&&!(row[0]&&(!/^[0-9']/.test(row[0])||/[\u3400-\u9fff]/u.test(row[0]))&&row.slice(1).every(c=>!c)));if(!table.length)throw Error('请粘贴 SPU、SKU、简称、售价');
    const names=table[0].map(normalize);const hasHeader=names.some(n=>['spu','商品id'].includes(n));let mapping;
    if(hasHeader){const find=aliases=>{const ids=names.map((n,i)=>aliases.includes(n)?i:-1).filter(i=>i>=0);if(ids.length>1)throw Error('表头列重复');return ids[0]??-1;};mapping={spu:find(['spu','商品id']),sku:find(['sku','skuid']),name:find(['简称','sku名称']),price:find(['售价','标价','价格'])};if(mapping.spu<0||mapping.name<0||mapping.price<0)throw Error('表头必须含 SPU、简称、售价（或标价）');table.shift();}
    const result=[],seen=new Map();
    table.forEach((cols,i)=>{const line=i+(hasHeader?2:1);if(hasHeader&&cols.map(normalize).join('\t')===names.join('\t'))return;
      if(!hasHeader&&cols.length<3){
        const error=`第 ${line} 行至少需要三列`;
        if(!skipInvalidRows)throw Error(error);
        result.push({spu:(cols[0]||'').replace(/^'/,''),skuId:(cols[1]||'').replace(/^'/,''),name:cols[1]||'',cents:null,line,rawPrice:'',status:'预检异常已跳过',error,importError:true});return;
      }
      let m=mapping;
      if(!m){let nameIndex=cols.length===3?1:2;while(nameIndex<cols.length-1&&!cols[nameIndex])nameIndex++;m={spu:0,sku:cols.length===3?-1:1,name:nameIndex<cols.length-1?nameIndex:-1,price:cols.length-1};}
      const spu=(cols[m.spu]||'').replace(/^'/,'');const skuId=(m.sku<0?'':cols[m.sku]||'').replace(/^'/,'');const name=cols[m.name]||'';
      const invalidSpu=!/^[1-9]\d{14,19}$/.test(spu),invalidSku=skuId&&!/^[1-9]\d{9,19}$/.test(skuId);
      if(invalidSpu||(invalidSku&&!allowSkuFallback)){
        const error=`导入数据第 ${line} 行：${[invalidSpu?'SPU 无效（'+spu+'）':'',invalidSku?'SKU ID 无效（'+skuId+'）':''].filter(Boolean).join('；')}，需完整文本 ID；此行号不含空行和分组标题`;
        if(!skipInvalidIds)throw Error(error);
        result.push({spu,skuId,name,cents:null,line,rawPrice:cols[m.price]||'',status:'ID 无效已跳过',error,importError:true});return;
      }
      if(!normalize(name)){
        const error=`第 ${line} 行简称为空`;
        if(!skipInvalidRows)throw Error(error);
        result.push({spu,skuId,name,cents:null,line,rawPrice:cols[m.price]||'',status:'预检异常已跳过',error,importError:true});return;
      }
      let cents;try{cents=money(cols[m.price]||'');}catch(e){
        const error=`第 ${line} 行：${e.message}`;
        if(!skipInvalidRows)throw Error(error);
        result.push({spu,skuId,name,cents:null,line,rawPrice:cols[m.price]||'',status:'预检异常已跳过',error,importError:true});return;
      }
      const key=spu+'|'+skuId+'|'+normalize(name);
      if(seen.has(key)){
        const old=seen.get(key);
        if(old.cents!==cents){
          const error=`第 ${line} 行重复 SKU 的价格冲突`;
          if(!skipInvalidRows)throw Error(error);
          old.importError=true;old.status='预检异常已跳过';old.error=error;
          result.push({spu,skuId,name,cents:null,line,rawPrice:cols[m.price]||'',status:'预检异常已跳过',error,importError:true});return;
        }
        return;
      }
      const r={spu,skuId,name,cents,line};seen.set(key,r);result.push(r);
    });if(!result.length)throw Error('没有有效数据行');return result;
  }
  function match(requested,catalog){
    const ids=new Set();for(const row of catalog){if(!/^[1-9]\d{9,19}$/.test(row.skuId)||ids.has(row.skuId))throw Error('真实 SKU ID 无效或重复');ids.add(row.skuId);}
    const results=requested.map(r=>{
      if(r.importError)return {...r};
      const byId=r.skuId?catalog.filter(s=>s.skuId===r.skuId):[];
      const found=byId.length?byId:catalog.filter(s=>normalize(s.name)===normalize(r.name)&&!s.name.includes('（规格未显示）'));
      const matchMethod=byId.length?'SPU + SKU ID':'SPU + 简称';
      if(found.length!==1)return {...r,inputSkuId:r.skuId,status:found.length?'简称不唯一已跳过':'ID 和简称未匹配已跳过',error:found.length?'SKU ID 未命中，完整简称对应多个 SKU':'SKU ID 无效或未命中，完整简称也未命中'};
      return {...r,inputSkuId:r.skuId,status:'匹配',skuId:found[0].skuId,pageName:found[0].name,before:found[0],matchMethod,nameDifferent:normalize(found[0].name)!==normalize(r.name)};
    });
    const matched=new Map();for(const r of results.filter(r=>r.status==='匹配')){if(!matched.has(r.skuId))matched.set(r.skuId,[]);matched.get(r.skuId).push(r);}for(const group of matched.values())if(new Set(group.map(r=>r.cents)).size>1)group.forEach(r=>r.status='目标价格冲突');else group.slice(1).forEach(r=>r.status='重复目标已合并');return results;
  }
  return {normalize,money,format,parse,match};
});

(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./core.js'));else root.PriceAdjustAdapter=factory(root.PriceAdjustCore);})(globalThis,C=>{
 'use strict';
 const text=e=>(e?.innerText??e?.textContent??'').trim();const compact=s=>s.replace(/\s/g,'');const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const one=(items,message)=>{if(items.length!==1)throw Error(message);return items[0];};
 const multiSpecError=message=>Object.assign(new Error(message),{code:'UNSUPPORTED_MULTI_SPEC'});
 function layout(root){
   const table=one([...root.querySelectorAll('.ecom-g-table')].filter(t=>[...t.querySelectorAll('th')].some(h=>compact(text(h))==='SKUID')),'无法唯一定位含 SKUID 的价格表');
   const headers=[...table.querySelectorAll('th')].map(h=>compact(text(h)));const index=label=>one(headers.map((s,i)=>s===label?i:-1).filter(i=>i>=0),`无法唯一定位“${label}”列`);
   const cols={price:index('价格'),sku:index('SKUID'),code:index('商家编码'),state:index('SKU状态')};
   const specEnd=headers.findIndex(h=>['关联货品','价格','到手价'].includes(h));
   if(specEnd<1||headers.slice(0,specEnd).some(h=>!h))throw Error('无法识别规格名称列');
   const holder=one([...table.querySelectorAll('.ecom-g-table-tbody-virtual-holder')],'未知价格表滚动布局');
   return {table,holder,cols,headers,specEnd,multi:specEnd>1,headerCells:[...table.querySelectorAll('th')]};
 }
 function alignedCells(row,l){
   const cells=[...row.cells];
   if(cells.some(c=>c.colSpan!==1))throw multiSpecError('暂不支持跨列合并的价格表');
   if(cells.length===l.headers.length)return cells;
   const aligned=new Array(l.headers.length);
   for(const cell of cells){
     const rect=cell.getBoundingClientRect();
     const indices=l.headerCells.map((h,i)=>{const r=h.getBoundingClientRect();return rect.right>rect.left&&r.right>r.left&&Math.abs(r.left-rect.left)<3&&Math.abs(r.right-rect.right)<3?i:-1;}).filter(i=>i>=0);
     if(indices.length!==1||aligned[indices[0]])throw multiSpecError('多规格单元格无法与表头唯一对齐');
     aligned[indices[0]]=cell;
   }
   return aligned;
 }
 function rowInfo(row,l){
   const cells=alignedCells(row,l);
   for(const i of Object.values(l.cols))if(!cells[i]||cells[i].rowSpan!==1)throw multiSpecError('价格或 SKU 业务列缺失或合并');
   const input=one([...cells[l.cols.price].querySelectorAll('input[type="number"]')],'价格列没有唯一金额输入框');
   if(input.disabled||input.readOnly)throw Error('标价不可编辑');
   const skuId=text(cells[l.cols.sku]);if(!/^[1-9]\d{9,19}$/.test(skuId))throw Error('真实 SKU ID 不可读取');
   const parts=Array.from({length:l.specEnd},(_,i)=>text(cells[i]));
   if(!l.multi&&!parts[0])throw Error('配置名称缺失');
   const codeInputs=cells[l.cols.code].querySelectorAll('input');if(codeInputs.length>1)throw Error('商家编码结构异常');
   return {input,row,cells,parts,data:{skuId,name:parts.join(' / '),cents:C.money(input.value),code:codeInputs.length?codeInputs[0].value:text(cells[l.cols.code]),state:text(cells[l.cols.state])}};
 }
 function visibleRows(l){return [...l.table.querySelectorAll('tr.ecom-g-table-row')].filter(r=>!r.classList.contains('ecom-g-table-row-extra'));}
 // Names are display information; only the real SKU cell identifies a writable row.
 function collectNames(l,infos,known){
   const metadata=[...l.table.querySelectorAll('tr.ecom-g-table-row-extra')].map(row=>({row,cells:alignedCells(row,l)}));
   for(const info of infos){
     const parts=known.get(info.data.skuId)||new Array(l.specEnd).fill('');
     const rowRect=info.row.getBoundingClientRect(),center=(rowRect.top+rowRect.bottom)/2;
     for(let i=0;i<l.specEnd;i++){
       const values=new Set(info.parts[i]?[info.parts[i]]:[]);
       for(const source of [...metadata,...infos]){
         const cell=source.cells[i];if(!cell||!text(cell))continue;
         const aliases=(source.row.getAttribute('data-row-key')||'').split(',').map(s=>s.trim());
         const rect=cell.getBoundingClientRect();
         const byKey=source.row.classList.contains('ecom-g-table-row-extra')&&aliases.includes(info.data.skuId);
         const bySpan=cell.rowSpan>1&&rect.bottom>rect.top&&center>=rect.top&&center<rect.bottom;
         if(byKey||bySpan)values.add(text(cell));
       }
       if(values.size>1)throw multiSpecError('多规格展示信息存在冲突');
       const value=[...values][0];if(value){if(parts[i]&&parts[i]!==value)throw Error('扫描期间 SKU 规格变化');parts[i]=value;}
     }
     known.set(info.data.skuId,parts);
   }
 }
 function coverage(l,rows){
   const h=l.holder,height=h.clientHeight,total=h.scrollHeight;if(height<=0||total<=0)throw Error('价格列表不可见');
   const top=h.getBoundingClientRect().top;const spans=rows.map(r=>{const b=r.getBoundingClientRect();return {start:b.top-top+h.scrollTop,end:b.bottom-top+h.scrollTop};}).sort((a,b)=>a.start-b.start);
   let cursor=h.scrollTop;for(const s of spans){if(s.end<=cursor)continue;if(s.start>cursor+2)return false;cursor=Math.max(cursor,s.end);}return cursor>=Math.min(total,h.scrollTop+height)-2;
 }
 async function walk(root,guard=()=>{},visit){
   const l=layout(root);const h=l.holder;const old=h.scrollTop;const collected=new Map(),skuKeys=new Map(),known=new Map();let pos=0;const visited=new Set();
   const business=data=>({skuId:data.skuId,cents:data.cents,code:data.code,state:data.state});
   const locate=(key,sku)=>one(visibleRows(l).filter(r=>r.getAttribute('data-row-key')===key&&rowInfo(r,l).data.skuId===sku),'真实 SKU 行丢失或重复');
   try{for(let page=0;page<600;page++){
     guard();if(!root.isConnected)throw Error('价格窗口已关闭');h.scrollTop=pos;h.dispatchEvent(new h.ownerDocument.defaultView.Event('scroll',{bubbles:true}));await pause(80);
     const deadline=Date.now()+2500;let rows;
     while(true){guard();rows=visibleRows(l);if(coverage(l,rows))break;if(Date.now()>deadline)throw Error('虚拟价格列表未完整加载或滚动停滞');await pause(80);}
     const infos=rows.map(r=>rowInfo(r,l));
     if(new Set(infos.map(i=>i.data.skuId)).size!==infos.length)throw Error('真实 SKU ID 重复');
     collectNames(l,infos,known);
     for(const original of infos){
       guard();const key=original.row.getAttribute('data-row-key'),sku=original.data.skuId;
       if(!key||(skuKeys.has(sku)&&skuKeys.get(sku)!==key))throw Error('虚拟行与 SKU ID 映射重复或变化');skuKeys.set(sku,key);
       let info=rowInfo(locate(key,sku),l);
       if(visit&&!visited.has(sku)){await visit(info,l,key);visited.add(sku);info=rowInfo(locate(key,sku),l);}
       const existing=collected.get(sku);if(existing&&JSON.stringify(business(existing))!==JSON.stringify(business(info.data)))throw Error('扫描期间 SKU 标价或状态变化');collected.set(sku,info.data);
     }
     const max=Math.max(0,h.scrollHeight-h.clientHeight);if(h.scrollTop>=max-1){if(!collected.size)throw Error('SKU 列表为空');return [...collected.values()].map(r=>({...r,name:(known.get(r.skuId)||[]).map(s=>s||'（规格未显示）').join(' / ')})).sort((a,b)=>a.skuId.localeCompare(b.skuId));}
     const next=Math.min(max,h.scrollTop+Math.max(1,Math.floor(h.clientHeight/2)));if(next<=pos)throw Error('价格列表滚动无进展');pos=next;
   }throw Error('价格列表过长，停止扫描');}
   finally{if(h.isConnected){h.scrollTop=old;h.dispatchEvent(new h.ownerDocument.defaultView.Event('scroll',{bubbles:true}));}}
 }
 const scan=(root,guard)=>walk(root,guard);
 function assertSame(before,after){if(JSON.stringify(before)!==JSON.stringify(after))throw Error('SKU、标价、编码或状态已变化，请重新预检');}
 function assertPrices(before,after,targets){const expected=before.map(r=>{const t=targets.find(t=>t.skuId===r.skuId);return t?{...r,cents:t.cents}:r;});assertSame(expected,after);}
 function setInput(input,value){const win=input.ownerDocument.defaultView;Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new win.Event('input',{bubbles:true}));input.dispatchEvent(new win.Event('change',{bubbles:true}));input.dispatchEvent(new win.FocusEvent('blur',{bubbles:true}));}
 async function write(root,targets,before,guard=()=>{}){
   if(!targets.length||new Set(targets.map(t=>t.skuId)).size!==targets.length||targets.some(t=>!before.some(r=>r.skuId===t.skuId)||C.money(C.format(t.cents))!==t.cents))throw Error('目标标价或 SKU 无效');
   assertSame(before,await scan(root,guard));const done=new Set();
   await walk(root,guard,async(info)=>{const target=targets.find(t=>t.skuId===info.data.skuId);if(!target)return;guard();const old=before.find(r=>r.skuId===target.skuId);assertSame([{...old,name:info.data.name}],[info.data]);if(info.data.cents!==target.cents){setInput(info.input,C.format(target.cents));await pause(100);}done.add(target.skuId);});
   if(done.size!==targets.length)throw Error('部分目标 SKU 未写入，停止保存');assertPrices(before,await scan(root,guard),targets);
 }
 return {text,scan,write,assertSame,assertPrices,setInput};
});

(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./core.js'),require('./adapter.js'));else root.PriceAdjustRunner=factory(root.PriceAdjustCore,root.PriceAdjustAdapter);})(globalThis,(C,A)=>{
  'use strict';
  class BatchStop extends Error{}
  const verifiedStatuses=['已验证改价'];
  const unchangedStatuses=['原标价已相同'];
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
      const pending=count(r=>r.status==='匹配');
      const verified=count(r=>verifiedStatuses.includes(r.status));
      const unchanged=count(r=>unchangedStatuses.includes(r.status));
      const needsVerification=count(r=>r.status==='保存结果待核实');
      return this.summary={total:this.results.length,pending,verified,unchanged,needsVerification,skipped:Math.max(0,this.results.length-pending-verified-unchanged-needsVerification),preflightFailedSpus:this.failureGroups('preflight'),executionFailedSpus:this.failureGroups('execution')};
    }
    summaryText(prefix='汇总'){
      const s=this.summarize();
      return `${prefix}：共 ${s.total} 条；待执行 ${s.pending}，已验证 ${s.verified}，原标价已相同 ${s.unchanged}，结果待核实 ${s.needsVerification}，异常或未匹配跳过 ${s.skipped}；预检失败 ${s.preflightFailedSpus.length} 个 SPU，执行失败 ${s.executionFailedSpus.length} 个 SPU`;
    }
    failureDetailsText(){
      const s=this.summarize();
      const format=(label,groups)=>groups.length?`${label}（${groups.length}）：\n${groups.map(x=>`${x.spu}：${x.reasons.join('；')}`).join('\n')}`:`${label}（0）：无`;
      return `${format('预检失败 SPU',s.preflightFailedSpus)}\n${format('执行失败 SPU',s.executionFailedSpus)}`;
    }
    async closeIfOpen(){
      try{await this.port.close();return true;}
      catch(error){this.emit(`关闭价格窗口失败：${error.message}`);return false;}
    }
    markPreflightFailure(rows,error,status='预检异常已跳过'){
      const mapped=rows.map(r=>({...r,shop:this.shopName,stage:'preflight',status,error:error.message}));
      this.results.push(...mapped);this.summarize();return mapped;
    }
    async prepare(input){
      this.ready=false;this.stopped=false;this.groups=[];this.results=[];this.shopName=this.port.shop();
      if(!this.shopName)throw Error('未识别当前店铺');
      const parsed=C.parse(input,{skipInvalidIds:true,skipInvalidRows:true,allowSkuFallback:true});
      const importFailures=parsed.filter(r=>r.importError);
      this.results.push(...importFailures.map(r=>({...r,shop:this.shopName,stage:'preflight'})));
      const errorsBySpu=new Map();
      for(const failure of importFailures){
        if(!failure.spu)continue;
        if(!errorsBySpu.has(failure.spu))errorsBySpu.set(failure.spu,[]);
        const reason=failure.error||failure.status;
        if(reason&&!errorsBySpu.get(failure.spu).includes(reason))errorsBySpu.get(failure.spu).push(reason);
      }
      const map=new Map();
      for(const row of parsed.filter(r=>!r.importError)){
        if(errorsBySpu.has(row.spu))continue;
        if(!map.has(row.spu))map.set(row.spu,[]);
        map.get(row.spu).push(row);
      }
      for(const [spu,reasons] of errorsBySpu){
        const pending=parsed.filter(r=>r.spu===spu&&!r.importError);
        if(!pending.length)continue;
        const error=Error(`同一 SPU 存在无效导入数据：${reasons.join('；')}`);
        this.markPreflightFailure(pending.map(r=>({...r,inputSkuId:r.skuId||'',skuId:''})),error);
      }
      for(const [spu,rows] of map){
        let closeNeeded=false;
        try{
          this.guard();this.emit(`正在预检 ${spu}`);
          await this.port.open(spu,()=>this.guard(),step=>this.emit(`${spu}：${step}`));closeNeeded=true;this.guard();
          this.emit(`${spu}：扫描 SKU 价格列表`);
          const baseline=await this.port.read(spu,()=>this.guard());
          const results=C.match(rows,baseline).map(r=>({...r,shop:this.shopName}));
          for(const result of results)if(result.status!=='匹配')result.stage='preflight';
          const failed=results.filter(result=>result.stage==='preflight'&&result.status!=='重复目标已合并');
          if(failed.length){
            const reasons=[...new Set(failed.map(result=>result.error||result.status).filter(Boolean))];
            const error=`同一 SPU 预检未通过：${reasons.join('；')}`;
            for(const result of results)if(result.status==='匹配')Object.assign(result,{stage:'preflight',status:'预检异常已跳过',error});
            await this.port.close();closeNeeded=false;this.guard();
            this.results.push(...results);this.summarize();this.emit(`${spu} 预检未通过，已跳过：${reasons.join('；')}`);continue;
          }
          await this.port.close();closeNeeded=false;this.guard();
          this.groups.push({spu,baseline,results});this.results.push(...results);this.summarize();this.emit(`已预检 ${spu}`);
        }catch(error){
          if(closeNeeded)await this.closeIfOpen();
          if(error instanceof BatchStop||error.batchFatal){this.emit(error.message);throw error;}
          const status=error.code==='UNSUPPORTED_MULTI_SPEC'?'多规格已跳过':'预检异常已跳过';
          const failed=this.markPreflightFailure(rows.map(r=>({...r,inputSkuId:r.skuId||'',skuId:''})),error,status);
          this.emit(`${spu} 预检异常，已跳过 ${failed.length} 条：${error.message}`);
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
          this.guard();this.emit(`正在核对 ${group.spu}`);
          await this.port.open(group.spu,()=>this.guard());closeNeeded=true;this.guard();
          const fresh=await this.port.read(group.spu,()=>this.guard());A.assertSame(group.baseline,fresh);
          const changed=targets.filter(t=>t.before.cents!==t.cents);
          for(const target of targets)if(!changed.includes(target))target.status='原标价已相同';
          if(!changed.length){
            await this.port.close();closeNeeded=false;this.emit(`${group.spu} 目标原标价已相同`);continue;
          }
          const targetsToWrite=changed.map(t=>({skuId:t.skuId,cents:t.cents}));
          await this.port.write(group.spu,targetsToWrite,fresh,()=>this.guard());this.guard();
          for(const target of changed)target.status='等待保存';this.emit(`正在保存 ${group.spu}`);
          saveAttempted=true;await this.port.save(()=>this.guard());closeNeeded=false;this.guard();
          await this.port.open(group.spu,()=>this.guard());closeNeeded=true;this.guard();
          const after=await this.port.read(group.spu,()=>this.guard());A.assertPrices(fresh,after,targetsToWrite);
          for(const target of changed){target.status='已验证改价';target.after=after.find(r=>r.skuId===target.skuId);target.verifiedAt=new Date().toISOString();}
          await this.port.close();closeNeeded=false;this.emit(`${group.spu} 已保存并回读验证`);
        }catch(error){
          if(closeNeeded)await this.closeIfOpen();
          for(const target of targets)if(![...verifiedStatuses,...unchangedStatuses].includes(target.status)){
            target.stage='execution';target.status=saveAttempted?'保存结果待核实':'执行异常已跳过';target.error=error.message;
          }
          this.summarize();
          if(error instanceof BatchStop||error.batchFatal){this.emit(error.message);throw error;}
          this.emit(`${group.spu} 执行异常，已跳过：${error.message}`);
        }
      }
      this.emit(`执行完成。${this.summaryText('汇总')}`);
    }
  }
  return {Runner,BatchStop};
});

(function(root){
 'use strict';
 const A=root.PriceAdjustAdapter,text=A.text,visible=e=>!!e&&e.isConnected&&e.getClientRects().length>0;let context=null;
 const compact=s=>s.replace(/\s/g,'');const fail=(message,{batchFatal=false,code}={})=>Object.assign(Error(message),{...(batchFatal?{batchFatal:true}:{}),...(code?{code}:{})});const one=(a,m,options)=>{if(a.length!==1)throw fail(m,options);return a[0];};const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const button=(root,label,options)=>one([...root.querySelectorAll('button')].filter(e=>visible(e)&&compact(text(e))===label),'无法唯一定位'+label+'按钮',options);
 const click=e=>{if(!visible(e)||e.disabled)throw Error('控件不可用');e.click();};
 async function wait(fn,message,guard=()=>{},ms=12000,options){const end=Date.now()+ms;while(Date.now()<end){guard();const result=fn();if(result)return result;await pause(150);}throw fail(message,options);}
 const modals=()=>[...document.querySelectorAll('.ecom-g-modal-content')].filter(visible);
 const priceModals=()=>modals().filter(e=>text(e).startsWith('编辑价格'));
 const shop=()=>{const nodes=[...document.querySelectorAll('[class*="index_userName__"]')].filter(visible);return nodes.length===1?text(nodes[0]):'';};
 const productTables=()=>[...document.querySelectorAll('table')].filter(t=>visible(t)&&!t.closest('.ecom-g-modal-content')&&[...t.querySelectorAll('thead th')].some(h=>compact(text(h))==='商品信息')&&[...t.querySelectorAll('thead th')].some(h=>compact(text(h))==='价格'));
 const productRows=()=>productTables().flatMap(t=>[...t.querySelectorAll('tr[data-row-key]')]).filter(visible);
 const listLoading=()=>productTables().some(t=>{
   const area=t.closest('.ecom-g-spin-nested-loading')||t.closest('.ecom-g-table-wrapper')||t.closest('.ecom-g-table')||t;
   return t.getAttribute('aria-busy')==='true'||area.getAttribute('aria-busy')==='true'||[...area.querySelectorAll('.ecom-g-spin-spinning, [aria-busy="true"]')].some(visible);
 });
 const findProduct=spu=>productRows().filter(r=>r.getAttribute('data-row-key')===spu&&text(r).includes(spu));
 async function settleList(guard,spu,{batchFatal=false}={}){
   let signature='',previous=[],since=Date.now();
   return wait(()=>{
     const rows=productRows(),next=rows.map(r=>r.getAttribute('data-row-key')).join('\n');
     if(productTables().length!==1||listLoading()||next!==signature||rows.length!==previous.length||rows.some((r,i)=>r!==previous[i])){previous=rows;signature=next;since=Date.now();return false;}
     if(Date.now()-since<900)return false;
     if(!spu)return true;
     const found=findProduct(spu);return found.length===1?found[0]:false;
   },spu?`查询结果未稳定显示商品 ${spu}`:'重置后的商品列表未稳定',guard,12000,{batchFatal});
 }
 function check(spu){
   if(!context||context.spu!==spu)throw Error('商品上下文不一致，请重新预检');
   if(shop()!==context.shop)throw fail('店铺已变化，请重新预检',{batchFatal:true});
   if(!visible(context.modal)||priceModals().length!==1||priceModals()[0]!==context.modal)throw Error('价格窗口已关闭或替换，请重新预检');
   const rows=findProduct(spu);
   if(rows.length!==1)throw Error(`商品列表已刷新，无法唯一定位 ${spu}，请重新预检`);
   context.row=rows[0];
   return context.modal;
 }
 async function open(spu,guard=()=>{},progress=()=>{}){
   guard();if(modals().length||[...document.querySelectorAll('.auxo-drawer-open')].some(visible))throw fail('请先完成或取消已有编辑窗口',{batchFatal:true});context=null;
   const tab=one([...document.querySelectorAll('[role="tab"]')].filter(e=>visible(e)&&compact(text(e))==='售卖中'),'找不到售卖中分类',{batchFatal:true});
   if(tab.getAttribute('aria-selected')!=='true'){click(tab);await wait(()=>tab.getAttribute('aria-selected')==='true','切换售卖中失败',guard,12000,{batchFatal:true});await pause(350);}
   progress('重置筛选，等待商品列表');click(button(document,'重置',{batchFatal:true}));await settleList(guard,null,{batchFatal:true});guard();
   progress('按 SPU 查询商品');const input=one([...document.querySelectorAll('input')].filter(e=>visible(e)&&e.placeholder==='请输入商品名称/商品ID/商家编码，多条可用逗号隔开'),'找不到商品搜索框',{batchFatal:true});A.setInput(input,spu);await pause(100);guard();click(button(document,'查询',{batchFatal:true}));
   const row=await settleList(guard,spu);
   guard();if(tab.getAttribute('aria-selected')!=='true')throw fail('商品分类改变',{batchFatal:true});
   const cols=[...row.closest('table').querySelectorAll('thead th')].map(e=>compact(text(e)));const priceIndex=cols.indexOf('价格');if(priceIndex<0)throw fail('商品列表没有价格列',{batchFatal:true});
   const icon=one([...row.cells[priceIndex].querySelectorAll('[data-kora="修改价格"]')],'该商品价格列没有唯一编辑图标');const openingShop=shop();progress('打开编辑价格窗口');click(icon.closest('a')||icon);
   await wait(()=>priceModals().length===1,'价格窗口未打开，可能商品列表刷新或编辑入口未响应；未自动重试',guard);
   const modal=await wait(()=>{const m=priceModals();return m.length===1&&m[0].querySelector('tr.ecom-g-table-row input')?m[0]:false;},'价格窗口已打开，但 SKU 数据未就绪',guard);
   context={spu,shop:openingShop,row,modal};check(spu);guard();
 }
 async function read(spu,guard=()=>{}){const modal=check(spu);return A.scan(modal,()=>{guard();check(spu);});}
 async function write(spu,targets,before,guard=()=>{}){const modal=check(spu);return A.write(modal,targets,before,()=>{guard();check(spu);});}
 async function close(){if(!context)throw Error('缺少商品上下文');const modal=check(context.spu);click(button(modal,'取消'));await wait(()=>!visible(modal),'价格窗口未关闭');context=null;}
 async function save(guard=()=>{}){guard();if(!context)throw Error('缺少商品上下文');const modal=check(context.spu);click(button(modal,'保存'));await wait(()=>!visible(modal),'保存结果未知，窗口未关闭，请核实后再继续',()=>{},25000);context=null;}
 root.PriceAdjustBrowser={shop,open,read,write,close,save};
})(globalThis);

(function(root){
  'use strict';
  if(document.getElementById('price-adjust-host'))return;
  const host=document.createElement('div');host.id='price-adjust-host';document.body.append(host);const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=`<style>
    :host{all:initial;font:14px/1.5 "Microsoft YaHei",sans-serif;color:#24344a}
    *{box-sizing:border-box}button,textarea{font:inherit}button{cursor:pointer;border:1px solid #c4d2e4;background:#fff;border-radius:6px;padding:8px 12px;color:#24344a}button:hover{background:#edf4fc}button:disabled{opacity:.45;cursor:not-allowed}
    #launch{position:fixed;left:22px;bottom:76px;z-index:2147483646;background:#166b66;color:white;border:0;box-shadow:0 3px 14px #0002}
    #panel{position:fixed;left:20px;top:80px;width:min(760px,calc(100vw - 40px));max-height:calc(100vh - 110px);overflow:auto;z-index:2147483646;background:#f5f8fc;border:1px solid #b7cbe4;border-radius:10px;box-shadow:0 12px 48px #183a6638;padding:20px}
    [hidden]{display:none!important}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}h2{margin:0;font-size:20px;color:#183e76}p{margin:8px 0;color:#53627a}label{display:block;font-weight:bold;margin:12px 0 6px}textarea{width:100%;min-height:116px;resize:vertical;padding:10px;border:1px solid #aebed3;border-radius:6px;background:white;font-family:Consolas,"Microsoft YaHei",monospace;font-size:13px}button.primary{background:#166b66;color:#fff;border-color:#166b66}button.danger{background:#a63c29;color:#fff;border-color:#a63c29}.actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.status{border-left:3px solid #166b66;padding:8px 12px;background:#eaf1fb;white-space:pre-wrap}.summary{font-weight:bold;margin:12px 0}.failures{white-space:pre-wrap;margin:0 0 12px;padding:10px 12px;background:#fff7e8;border:1px solid #ead4a6;border-radius:6px;color:#744b12;font-size:12px}.table{max-height:290px;overflow:auto;border:1px solid #d0dbe9;background:white}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:9px 8px;text-align:left;border-bottom:1px solid #e1e7ef;vertical-align:top}th{position:sticky;top:0;background:#eaf0f8;white-space:nowrap}td:first-child{font-family:Consolas,monospace}small{color:#607289;display:block;word-break:break-all}.ok{color:#176645}.error{color:#a63c29}#consentLabel{font-weight:normal;display:flex;gap:8px;align-items:flex-start}#consent{margin-top:4px}
  </style><button id="launch">标价调整自动化</button><section id="panel" hidden aria-label="标价调整自动化"><header><h2>标价调整自动化</h2><button id="collapse">收起</button></header><p>按 SPU 搜索，优先按真实 SKU ID 定位，ID 无效或未命中时按完整简称唯一匹配，将售价写入弹窗“价格”栏作为新标价。</p><label for="input">粘贴原表：第一列 SPU · 第三列简称（跳过空白列）· 最后一列售价</label><textarea id="input" spellcheck="false" placeholder="SPU&#9;SKU&#9;简称&#9;售价&#10;完整商品ID&#9;真实SKU ID&#9;完整SKU名称&#9;新标价"></textarea><p>支持 Excel 或 Markdown 表格；自动跳过分组标题和空行，库存列不参与改价。SPU 使用文本格式。支持多规格；有问题的 SPU 会跳过，预检通过的 SPU 继续执行，最后分别汇总预检失败和执行失败的 SPU。</p><div class="actions"><button id="preview" class="primary">预检匹配</button><button id="stop" disabled>停止</button><button id="export" disabled>导出结果</button><button id="clear" type="button">清空数据</button></div><div id="status" class="status" role="status" aria-live="polite">请在目标店铺的商品管理页面开始。</div><div id="summary" class="summary"></div><div id="failures" class="failures" hidden></div><div class="table" hidden id="tableWrap"><table><thead><tr><th>SPU / SKU ID</th><th>简称 / 页面名称</th><th>标价变化</th><th>状态</th></tr></thead><tbody id="results"></tbody></table></div><label id="consentLabel"><input type="checkbox" id="consent" disabled><span>已核对店铺和命中 SKU，按预览新标价修改这些 SKU，异常项跳过。</span></label><button id="execute" class="danger" disabled>执行改价并保存</button><p>停止后不再提交后续商品。若已提交保存，需核实结果后再重新预检。</p></section>`;
  const $=id=>shadow.getElementById(id);let runner=null,busy=false;
  function render(message){
    if(message)$('status').textContent=message;
    const results=runner?.results||[];const matches=results.filter(r=>r.status==='匹配').length;
    $('preview').disabled=busy;$('input').disabled=busy;$('stop').disabled=!busy;$('export').disabled=!results.length;
    $('clear').disabled=busy;
    $('consent').disabled=busy||!runner?.ready||!matches;$('execute').disabled=busy||!runner?.ready||!matches||!$('consent').checked;
    $('tableWrap').hidden=!results.length;$('summary').textContent=runner?`${runner.shopName||'未识别店铺'} · ${runner.summaryText('进度')}`:'';
    const failures=runner?.failureDetailsText()||'';$('failures').textContent=failures;$('failures').hidden=!failures;
    $('results').replaceChildren();
    for(const item of results){const tr=document.createElement('tr');
      const id=document.createElement('td');id.textContent=item.spu;const sub=document.createElement('small');sub.textContent=(item.skuId||'无唯一 SKU')+(item.matchMethod==='SPU + 简称'?` · 按简称匹配（原 SKU：${item.inputSkuId||'空'}）`:'');id.append(sub);
      const name=document.createElement('td');name.textContent=item.name;const page=document.createElement('small');page.textContent=(item.pageName||'')+(item.nameDifferent?' · 简称不同，已按 SPU＋SKU ID 匹配':'');name.append(page);
      const stock=document.createElement('td');stock.textContent=item.before?`${root.PriceAdjustCore.format(item.before.cents)} → ${root.PriceAdjustCore.format(item.cents)}`:'—';if(item.before){const diff=document.createElement('small');const change=item.cents-item.before.cents;diff.textContent=`变动 ${change>=0?'+':'-'}${root.PriceAdjustCore.format(Math.abs(change))} 元`;stock.append(diff);}
      const state=document.createElement('td');state.textContent=item.status;state.className=['匹配','已验证改价','原标价已相同'].includes(item.status)?'ok':'error';if(item.error){const detail=document.createElement('small');detail.textContent=item.error;state.append(detail);}tr.append(id,name,stock,state);$('results').append(tr);
    }
  }
  $('launch').onclick=()=>{$('panel').hidden=!$('panel').hidden;};$('collapse').onclick=()=>{$('panel').hidden=true;};
  $('input').oninput=()=>{if(runner)runner.ready=false;$('consent').checked=false;render('输入已变化，请重新预检');};
  $('consent').onchange=()=>render();
  $('clear').onclick=()=>{if(busy)return;if(runner)runner.ready=false;runner=null;$('input').value='';$('consent').checked=false;render('已清空粘贴数据，请粘贴新数据后重新预检。');$('input').focus();};
  $('stop').onclick=()=>{runner?.stop();$('consent').checked=false;render();};
  async function task(fn){if(busy)return;busy=true;render();try{await fn();}catch(error){if(runner)runner.ready=false;$('status').textContent=`已停止：${error.message}\n如窗口中已有填写内容，请自行核对后保存或取消。`;}finally{busy=false;render();}}
  $('preview').onclick=()=>task(async()=>{$('consent').checked=false;runner=new root.PriceAdjustRunner.Runner(root.PriceAdjustBrowser,(_r,message)=>render(message));await runner.prepare($('input').value);});
  $('execute').onclick=()=>task(async()=>{if(!$('consent').checked)throw Error('请先核对预览');await runner.execute();$('consent').checked=false;});
  $('export').onclick=()=>{const blob=new Blob([JSON.stringify({version:'0.2.5',exportedAt:new Date().toISOString(),shop:runner.shopName,summary:runner.summarize(),results:runner.results,log:runner.log},null,2)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`标价调整结果_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
})(globalThis);


})();
