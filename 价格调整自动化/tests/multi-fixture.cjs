const {fixture}=require('./fixture.cjs');
function multiFixture({count=12,omitted=false,sharedKeys=false}={}){
 const f=fixture({count}),doc=f.d.window.document;
 const labels=['配置','颜色','套餐','价格','到手价','SKUID','商家编码','预览图','SKU状态'];
 f.root.querySelector('thead tr').innerHTML=labels.map(h=>`<th>${h}</th>`).join('');
 const rect=(col,top=0,height=90)=>({left:col*120,right:(col+1)*120,top,bottom:top+height,width:120,height});
 [...f.root.querySelectorAll('th')].forEach((h,i)=>h.getBoundingClientRect=()=>rect(i));
 f.records.forEach((r,i)=>{r.parts=[`${i<4?'14490F':'12600KF'}无卡主机`,Math.floor(i/2)%2?'白色':'黑色',i%2?'32G+1T':'16G+512G'];if(sharedKeys)r.key='group-key';});
 function render(){
   const first=Math.floor(f.holder.scrollTop/90),inner=f.holder.querySelector('#inner');inner.replaceChildren();
   for(let idx=first;idx<Math.min(count,first+4);idx++){
     const r=f.records[idx],row=doc.createElement('tr');row.className='ecom-g-table-row';row.dataset.rowKey=r.key;
     const top=()=>idx*90-f.holder.scrollTop;row.getBoundingClientRect=()=>({top:top(),bottom:top()+90,height:90});
     const values=['','',r.parts[2],`<input type="number" value="${(r.cents/100).toFixed(2)}">`,'￥4000.00',r.skuId,`<input value="${r.code}">`,'',r.state];
     values.forEach((value,col)=>{if(omitted&&col<2)return;const td=doc.createElement('td');td.innerHTML=value;td.getBoundingClientRect=()=>rect(col,top());row.append(td);});
     row.querySelector('input').addEventListener('input',e=>r.cents=Math.round(Number(e.target.value)*100));inner.append(row);
     const overlay=doc.createElement('tr');overlay.className='ecom-g-table-row ecom-g-table-row-extra';overlay.dataset.rowKey=r.skuId;
     overlay.innerHTML=labels.map((_,i)=>`<td>${i<2?r.parts[i]:''}</td>`).join('');inner.append(overlay);
   }
 }
 f.holder.addEventListener('scroll',render);render();return f;
}
module.exports={multiFixture};
