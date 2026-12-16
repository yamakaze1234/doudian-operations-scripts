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
