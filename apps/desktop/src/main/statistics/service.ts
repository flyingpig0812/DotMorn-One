import path from 'node:path';
import {Worker} from 'node:worker_threads';
import type {Request,Report} from '../../shared/statistics.ts';
import type {TaskItem} from '../../shared/contracts.ts';
import type {Vault} from '../vault.ts';
import {attachStatistics,fact} from './journal.ts';
import type {Input} from './store.ts';

export function connectStatistics(v:Vault,profile:string){
  let chain=Promise.resolve(),scheduled=false;
  function dispatch(input?:Input){
    const promise=chain.then(()=>new Promise<Report>((resolve,reject)=>{
      const worker=new Worker(path.join(__dirname,'statistics-worker.cjs'),{workerData:{root:v.root,profile,input}});
      worker.once('message',resolve);
      worker.once('error',()=>reject(Error('统计暂不可用，请检查本地数据目录。')));
      worker.once('exit',()=>reject(Error('统计线程已停止')));
    }));
    chain=promise.then(()=>{},()=>{});
    return promise;
  }
  attachStatistics(v,profile,()=>{
    if(scheduled)return;
    scheduled=true;
    setTimeout(()=>{scheduled=false;void dispatch().catch(()=>{})},150).unref();
  });
  return (request:Request,tasks:TaskItem[])=>{
    const grouped=new Map<string,Input['files'][number]>();
    for(const t of tasks){
      const s=grouped.get(t.path)??{file:t.path,inbox:t.inbox,tasks:[]};
      s.tasks.push(fact(t));grouped.set(t.path,s);
    }
    return dispatch({request,files:[...grouped.values()],warning:v.statisticsFailed});
  };
}
