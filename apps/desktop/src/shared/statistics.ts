export type Point={day:string;count:number};
export type Filter={project:string;source:string;repeat:string};
export type Summary={
  breakdown:Record<string,string>;days:Point[];projects:string[];first:string;missing:number;overdue:number;
  groups:{project:string;count:number}[];quality:number[];warning:boolean;
};
export type Entry={id:string;title:string;project:string;day:string;at:number;path:string|null;offset:number|null;current:string|null};
export type Request=Filter & {start:string;end:string;today:string;day?:string;skip?:number};
export type Report=Summary & {entries:Entry[]};
export function iso(d:Date){return d.toISOString().slice(0,10)}
export function shift(day:string,n:number){
  const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);
}
export function period(today:string,range:string){
  if(range==='12m'){
    const d=new Date(today+'T00:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-11);
    return [iso(d),today];
  }
  if(range.length===4)return [range+'-01-01',range===today.slice(0,4)?today:range+'-12-31'];
  return [shift(today,1-Number(range)),today];
}
export function sequence(start:string,end:string){
  const result:string[]=[];
  for(let day=start;day<=end;day=shift(day,1))result.push(day);
  return result;
}
export function calendar(start:string,end:string){
  const offset=(new Date(start+'T00:00:00Z').getUTCDay()+6)%7;
  return sequence(shift(start,-offset),end);
}
export function metrics(days:Point[],today:string){
  const week=shift(today,-6),prev=shift(today,-13);
  let recent=0,previous=0,best=0,run=0,last='',bestEnd='';
  for(const {day,count} of days){
    if(day>today||!count)continue;
    if(day>=week)recent+=count;else if(day>=prev)previous+=count;
    run=last&&shift(last,1)===day?run+1:1;
    if(run>=best){best=run;bestEnd=day}
    last=day;
  }
  return {recent,previous,best,bestEnd,streak:last>=shift(today,-1)?run:0};
}
export function buckets(days:Point[],from:string,to:string,monthly=false){
  const values=new Map(days.map(d=>[d.day,d.count]));
  const dates=sequence(from,to),result:{day:string;end:string;count:number}[]=[];
  for(const [i,day] of dates.entries()){
    const prev=result.at(-1);
    if(prev&&(monthly||dates.length>366?prev.day.slice(0,7)===day.slice(0,7):dates.length>90&&i%7!==0)){
      prev.end=day;prev.count+=values.get(day)??0;
    }else result.push({day,end:day,count:values.get(day)??0});
  }
  return result;
}
