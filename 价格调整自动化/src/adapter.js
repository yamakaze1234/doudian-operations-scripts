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
