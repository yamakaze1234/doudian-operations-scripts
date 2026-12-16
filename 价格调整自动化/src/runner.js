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
