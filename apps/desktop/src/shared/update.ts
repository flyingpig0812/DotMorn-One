export type Kind='setup'|'portable'|'zip'|'deb'|'appimage'|'dev'|'unknown';
export type Mode='manual'|'automatic';
export const initial={mode:'automatic' as Mode,frequency:'daily' as 'launch'|'daily'|'weekly',channel:'stable' as 'stable'|'preview',backup:true,restart:true};
export type Preferences=typeof initial;
export type Stage='idle'|'checking'|'latest'|'available'|'downloading'|'paused'|'verifying'|'ready'|'deferred'|'preparing'|'installing'|'completed'|'failed'|'recovering';
export type Asset={name:string;size:number;sha256:string};
export type Release={version:string;date:string;notes:string;asset:Asset};
export type RecordRow={from:string;to:string;mode:Mode;checked:number;downloaded:number;time:number;error:string};
export type Status={kind:Kind;canUpdate?:boolean;current:string;prefs:Preferences;stage:Stage;message:string;checked:number;attempted?:number;retryAt?:number;limitedUntil?:number;downloaded:number;bytes:number;speed:number;ignored:string;remind:number;release?:Release;history:RecordRow[];prompt:number};
export type Command='status'|'configure'|'check'|'download'|'pause'|'cancel'|'ignore'|'later'|'show'|'install'|'reveal'|'ack';
export const repo='https://github.com/flyingpig0812/DotMorn-One';
export const versionPattern=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})(?:-(alpha|beta|rc)\.(0|[1-9]\d{0,4}))?$/;
export function compare(a:string,b:string){
  function parts(v:string){
    const p=versionPattern.exec(v);
    if(!p)throw Error('版本号不合法');
    return [+p[1],+p[2],+p[3],['alpha','beta','rc','stable'].indexOf(p[4]||'stable'),Number(p[5]||0)];
  }
  const x=parts(a),y=parts(b);
  for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];
  return 0;
}
export function preferences(input:Partial<Preferences>={}):Preferences{
  return {mode:input.mode==='manual'?'manual':'automatic',frequency:input.frequency==='launch'||input.frequency==='weekly'?input.frequency:'daily',
    channel:input.channel==='preview'?'preview':'stable',backup:input.backup!==false,restart:input.restart!==false};
}
export function due(p:Preferences,last:number,now:number,launch:boolean){
  return p.mode==='automatic'&&(p.frequency==='launch'?launch:now-last>=86400000*(p.frequency==='weekly'?7:1));
}
export function filename(v:string,k:Kind){
  if(!versionPattern.test(v)||!['setup','portable','zip'].includes(k))throw Error('当前版本不支持自动安装');
  return 'DotMorn-One-'+v+'-win-x64'+(k==='setup'?'-Setup.exe':k==='zip'?'.zip':'.exe');
}
