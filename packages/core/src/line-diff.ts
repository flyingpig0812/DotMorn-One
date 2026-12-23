export type DiffLine = {
  kind:'same'|'edit'|'add'|'remove';
  oldLine?:number;newLine?:number;
  oldText?:string;newText?:string;
  group:number;
};

// 先扣除相同首尾，剩余区间用最长公共子序列配对。限制单次分配及渲染量。
export function compareLines(history:string,current:string|null):DiffLine[]|null{
  if(history.length+(current?.length??0)>600000)return null;
  const a=history.split('\n'),b=current===null?[]:current.split('\n');
  if(a.length+b.length>5000)return null;
  let start=0,endA=a.length,endB=b.length;
  while(start<endA&&start<endB&&a[start]===b[start])start++;
  while(endA>start&&endB>start&&a[endA-1]===b[endB-1]){endA--;endB--}
  const rows=endA-start,cols=endB-start,stride=cols+1;
  if(rows*cols>1500000)return null;
  const lcs=new Uint16Array((rows+1)*stride);
  for(let i=rows-1;i>=0;i--)for(let j=cols-1;j>=0;j--){
    const k=i*stride+j;
    lcs[k]=a[start+i]===b[start+j]?1+lcs[k+stride+1]:Math.max(lcs[k+stride],lcs[k+1]);
  }
  const out:DiffLine[]=[];
  let group=0;
  const equal=(i:number,j:number)=>out.push({kind:'same',oldLine:i+1,newLine:j+1,oldText:a[i],newText:b[j],group:0});
  for(let i=0;i<start;i++)equal(i,i);
  let i=0,j=0;
  while(i<rows||j<cols){
    if(i<rows&&j<cols&&a[start+i]===b[start+j]){equal(start+i++,start+j++);continue}
    const left=i,right=j;
    while((i<rows||j<cols)&&!(i<rows&&j<cols&&a[start+i]===b[start+j])){
      const k=i*stride+j;
      if(j===cols||i<rows&&lcs[k+stride]>=lcs[k+1])i++;else j++;
    }
    group++;
    for(let n=0;n<Math.max(i-left,j-right);n++){
      const old=left+n<i?start+left+n:undefined, now=right+n<j?start+right+n:undefined;
      out.push({group,kind:old===undefined?'add':now===undefined?'remove':'edit',
        ...(old!==undefined&&{oldLine:old+1,oldText:a[old]}),...(now!==undefined&&{newLine:now+1,newText:b[now]})});
    }
  }
  while(endA<a.length)equal(endA++,endB++);
  return out;
}
