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
