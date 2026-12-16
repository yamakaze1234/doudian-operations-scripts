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
