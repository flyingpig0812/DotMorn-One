import type {TaskItem} from './contracts.ts';

// 同名任务、不同修订不能共享上下文。父子关系使用解析器提供的原文偏移。
export const identity=(task:TaskItem)=>JSON.stringify([task.path,task.offset,task.revision]);
export function taskContext(records:TaskItem[]){
  const all=new Map(records.map(t=>[identity(t),t]));
  const children=new Map<string,TaskItem[]>();
  const parentOf=(t:TaskItem)=>t.parent===undefined?undefined:all.get(identity({...t,offset:t.parent}));
  for(const task of all.values()){
    const parent=parentOf(task);
    if(!parent)continue;
    const id=identity(parent);
    if(!children.has(id))children.set(id,[]);
    children.get(id)!.push(task);
  }
  return {parentOf,childrenOf:(task:TaskItem)=>children.get(identity(task))??[]};
}
export function distinctTasks(tasks:TaskItem[]){
  return Array.from(new Map(tasks.map(task=>[identity(task),task])).values());
}
