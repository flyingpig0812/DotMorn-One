const groups={
 image:'png jpg jpeg gif webp avif bmp svg ico tif tiff heic heif psd ai eps',
 document:'pdf doc docx ppt pptx wps dps odt odp rtf epub mobi azw3',
 sheet:'xls xlsx xlsm et ods csv tsv',
 audio:'mp3 wav flac ogg m4a aac opus wma amr',
 video:'mp4 webm mov mkv avi wmv flv m4v',
 archive:'zip rar 7z tar gz bz2 xz',
 code:'txt log text json jsonl xml yaml yml toml ini conf properties html htm css scss less vue jsx tsx js ts mjs cjs java cs go php py rb rs c cpp h hpp sql kt swift dart lua scala sh ps1 bat cmd',
 other:'fig sketch xd dwg dxf step stl xmind mm vsd vsdx drawio ttf otf woff woff2 eml msg db sqlite sqlite3'
};
export type Group=keyof typeof groups;
export const labels:Record<Group,string>={image:'图片',document:'文档',sheet:'表格',audio:'音频',video:'视频',archive:'压缩包',code:'文本与代码',other:'其他'};
const byExt=new Map<string,Group>();
for(const k of Object.keys(groups) as Group[])for(const ext of groups[k].split(' '))byExt.set(ext,k);
export const extension=(p:string)=>/\.([a-z0-9]+)$/i.exec(p)?.[1].toLowerCase()||'';
export const group=(p:string)=>byExt.get(extension(p));
export const originalAsset=(p:string)=>/\.(png|jpe?g|gif|webp|avif|pdf|txt|csv|json|zip)$/i.test(p);
export const imageFile=(p:string)=>/\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i.test(p);
export const restricted=(p:string)=>!group(p)||/\.(js|mjs|cjs|jsx|ts|tsx|ps1|sh|cmd|bat|py|rb|php|lua|html?|svg|xlsm|eml|msg|jar)$/i.test(p);
export function viewer(p:string){
 const k=group(p),ext=extension(p);
 if(imageFile(p))return 'image';
 if(k==='audio'||k==='video'||k==='code')return k;
 if(['csv','tsv','xlsx','docx','zip','pdf'].includes(ext))return ext;
 return 'external';
}
export const MiB=1024**2;
export const limits={single:[10,25,50,100,200,500,1024],total:[100,200,500,1024,2048],count:[10,20,50,100]};
export const defaults={single:100,total:500,count:50,folder:'Assets',collision:'rename',duplicate:'ask',images:true,audio:true,video:true,cards:true,size:true,type:true,confirm:true,pdf:true,office:true,text:true};
export type Options=typeof defaults;
export type Meta={name:string;size:number};
export function errors(items:Meta[],o:Options){
 const bad:string[]=[];
 for(const k of ['single','total','count'] as const)if(!limits[k].includes(o[k]))bad.push('无效限制 '+k);
 if(o.single>o.total)bad.push('单个文件限制不能超过总量');
 if(!items.length||items.length>o.count)bad.push('一次可添加 1 到 '+o.count+' 个附件');
 for(const f of items){
 if(!group(f.name)||/[\\/:*?"<>|\u0000-\u001f]/.test(f.name)||f.name.startsWith('.')||/[\u202a-\u202e\u2066-\u2069]/.test(f.name))bad.push(f.name+' 文件名或格式不支持');
 if(!Number.isSafeInteger(f.size)||f.size<0||f.size>o.single*MiB)bad.push(f.name+' 超出单文件限制 '+o.single+' MiB');
 }
 if(items.reduce((n,f)=>n+f.size,0)>o.total*MiB)bad.push('总大小超过 '+o.total+' MiB');
 return bad;
}
export {formatBytes as bytes} from './format.ts';

export type PreviewData={size:number;url?:string;body?:Uint8Array;parts?:Record<string,Uint8Array>;entries?:string[]};
