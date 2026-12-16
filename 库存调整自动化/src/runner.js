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

