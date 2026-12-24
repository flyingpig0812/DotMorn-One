import type {Entry} from './contracts.ts';
export type Mode='节能'|'均衡'|'高性能';
export type Action='唤醒'|'暂停'|'继续'|'取消'|'重试'|'检查'|'重建'|Mode;
export type Progress={
  id:string; root:string; phase:'扫描目录'|'建立索引'|'自动备份';
  state:'进行中'|'已暂停'|'已取消'|'已完成'|'部分完成'|'失败';
  excluded:number; reused:number; found:number; folders:number; total:number; done:number; current:string;
  started:number; elapsed:number; errors:string[]; failures:number; mode:Mode;
  storage:string; bytes:number; version:number;
};
export type Branch={parent:string; items:Entry[]};
export type Snapshot={job:Progress; cache:string; entries?:Entry[]};
export function attach(tree:Entry[],branches:Branch[],folders:Map<string,Entry[]>){
  for(const {parent,items} of branches){
    const list=parent?folders.get(parent):tree;
    if(!list)throw Error('目录更新顺序异常');
    for(const item of items){
      list.push(item);
      if(item.children)folders.set(item.path,item.children);
    }
  }
}
