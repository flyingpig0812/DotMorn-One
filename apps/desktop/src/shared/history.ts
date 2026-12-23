export type VersionFile={path:string;hash:string;bytes:number};
export type Snapshot={id:string;time:number;reason:string;files:VersionFile[];excluded:string[]};
export const retentionOptions=[7,30,90,180,365,0];
export type BackupPrefs={retention:number;directory:string;auto:boolean;days:number;last:number;failure:string};
export type BackupInfo=BackupPrefs & {list:Snapshot[];usage:number;expired:string[];reclaim:number;offline?:string};
export type Compare={path:string;revision:string|null;before:string|null;after:string|null;bytes:number;changed:boolean};
export type BackupAction={kind:'list'|'backup'|'choose'|'clear';ids?:string[]}
  | {kind:'preview-retention'|'retention';days:number}
  | {kind:'preferences';auto:boolean;days:number}
  | {kind:'compare'|'copy'|'restore';id:string;paths:string[];check?:Record<string,string|null>};
export type BackupResult={info:BackupInfo;comparison?:Compare[];restored?:string[]};
