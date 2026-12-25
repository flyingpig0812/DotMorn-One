export const providers={local:'仅本地存储',external:'外部同步文件夹',webdav:'WebDAV',git:'Git',s3:'S3 兼容对象存储 / MinIO'} as const;
export type Provider=keyof typeof providers;
export const scopeLabels={notes:'Markdown 笔记',tasks:'独立任务',canvas:'白板',bases:'数据库',assets:'附件',extendedAssets:'扩展附件（Office、音视频、代码等）'};
export type Category=keyof typeof scopeLabels;
export const defaults={
  provider:'local' as Provider, endpoint:'', prefix:'DotMorn-One', username:'', bucket:'', region:'us-east-1', pathStyle:true,
  auto:false, minutes:5, startup:true, onSave:false, onExit:false, autoCommit:false,
  message:'DotMorn One 同步 {date} {time}', paused:false, ignore:'',
  notes:true, tasks:true, canvas:true, bases:true, assets:true, extendedAssets:false
};
export type SyncConfig=typeof defaults;
export type SyncKeys={password:string;access:string};
export const actions={upload:'上传',download:'下载',removeLocal:'删除本地',removeRemote:'删除远端',conflict:'冲突'};
export type Decision='local'|'remote'|'both'|'merge';
export type Change={path:string;kind:keyof typeof actions;size:number;renamed?:string;local:boolean;remote:boolean};
export type Plan={id:string;changes:Change[];first:boolean;danger:boolean;empty:boolean;unchanged:number;ignored:number;oversize?:string[];deletes:number};
export type Comparison={local?:string;remote?:string;base?:string;text:boolean;image:boolean};
export type Log={at:number;provider:Provider;status:'成功'|'失败'|'待确认'|'已停止';detail:string;trigger:string;count:number;elapsed:number};
export type SyncRequest={
  kind:'status'|'configure'|'test'|'browse'|'mkdir'|'preview'|'apply'|'compare'|'pause'|'resume'|'forget'|'history'|'auto'|'reset'|'guard'|'stop';
  config?:SyncConfig;keys?:SyncKeys;id?:string;path?:string;decisions?:Record<string,{choice:Decision;text?:string}>;
  approveDeletes?:boolean;approveRisk?:boolean;trigger?:'启动'|'定时'|'保存'|'退出'|'重试';dirty?:string[];
};
export type SyncReply={
  config:SyncConfig;message:string;busy:boolean;last:number;log?:Log[];plan?:Plan;comparison?:Comparison;folders?:string[];
  saved:'none'|'session'|'encrypted'|'locked';error?:boolean;retryAt:number;blocked:boolean;pending:number;hasConflict?:boolean;
  progress?:string;changed?:boolean;
};
export const remoteMode=(p:Provider)=>p==='webdav'||p==='s3';
export const activeMode=(p:Provider)=>remoteMode(p)||p==='git';
export const intervalOptions=[1,3,5,10,15,30,60];
export const retryDelays=[30000,60000,300000,900000] as const;
