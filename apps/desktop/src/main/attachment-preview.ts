import {createReadStream,promises as fs} from 'node:fs';
import {Readable} from 'node:stream';
import {inflateRawSync,crc32} from 'node:zlib';
import {randomUUID} from 'node:crypto';
import {extension,viewer,MiB} from '../shared/attachment-formats.ts';
import type {Vault} from './vault.ts';

export type PreviewData={size:number;url?:string;body?:Uint8Array;parts?:Record<string,Uint8Array>;entries?:string[]};
const media=new Map<string,{v:Vault;p:string}>();
const mime:Record<string,string>={mp3:'audio/mpeg',wav:'audio/wav',flac:'audio/flac',ogg:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska',m4v:'video/mp4'};
export async function serveMedia(request:Request,v:Vault){
 const target=media.get(request.url);
 if(!target||target.v!==v)return new Response(null,{status:404});
 const file=await v.resolve(target.p),st=await fs.stat(file),size=st.size;
 const range=request.headers.get('range'),m=range?.match(/^bytes=(\d+)-(\d*)$/);
 const start=Number(m?.[1]||0),end=Math.min(size-1,Number(m?.[2]||size-1));
 if(!st.isFile()||range&&!m||start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
 const headers=new Headers({'Content-Type':mime[extension(target.p)]||'application/octet-stream','Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 if(range)headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
 return new Response(request.method==='HEAD'?null:Readable.toWeb(createReadStream(file,{start,end})) as ReadableStream,{status:range?206:200,headers});
}
// Only inspect the central directory. Never extract archive paths to disk.
export function archive(data:Buffer,kind:string){
 const off=data.lastIndexOf(Buffer.from('504b0506','hex'));
 if(off<0||off+22>data.length||off+22+data.readUInt16LE(off+20)!==data.length)throw Error('无法识别 ZIP 目录');
 let pos=data.readUInt32LE(off+16),sum=0;
 const count=data.readUInt16LE(off+10),entries:string[]=[],parts:Record<string,Uint8Array>={};
 if(count>3000||data.readUInt32LE(off+4))throw Error('不支持分卷或超过 3000 项的压缩包');
 for(let i=0;i<count;i++){
 if(pos+46>off||data.readUInt32LE(pos)!==0x02014b50)throw Error('文件目录损坏');
 const method=data.readUInt16LE(pos+10),compressed=data.readUInt32LE(pos+20),size=data.readUInt32LE(pos+24),n=data.readUInt16LE(pos+28),loc=data.readUInt32LE(pos+42);
 const name=data.toString('utf8',pos+46,pos+46+n);
 if(n>1024||pos+46+n>off)throw Error('文件名过长或目录损坏');
 entries.push(name+' · '+size+' B');
 const wanted=kind==='docx'?/^word\/(document\.xml|_rels\/document\.xml\.rels|media\/[\w.-]+\.(png|jpe?g))$/i.test(name):kind==='xlsx'&&/^xl\/(sharedStrings|styles|workbook|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+)\.xml$/.test(name);
 if(wanted){
 if(data.readUInt16LE(pos+8)&1||![0,8].includes(method)||size>6*MiB||(sum+=size)>20*MiB||parts[name]||data.readUInt32LE(loc)!==0x04034b50)throw Error('Office 文件加密、过大或结构异常');
 const a=loc+30+data.readUInt16LE(loc+26)+data.readUInt16LE(loc+28);
 if(a+compressed>off)throw Error('Office 文件损坏');
 const raw=data.subarray(a,a+compressed),out=method===0?raw:inflateRawSync(raw,{maxOutputLength:size||1});
 if(out.length!==size||crc32(out)!==data.readUInt32LE(pos+16))throw Error('Office 内容校验失败');
 parts[name]=new Uint8Array(out);
 }
 pos+=46+n+data.readUInt16LE(pos+30)+data.readUInt16LE(pos+32);
 }
 return {entries,parts};
}
export async function attachmentPreview(v:Vault,p:string,info=false):Promise<PreviewData>{
 const file=await v.resolve(p),st=await fs.stat(file),size=st.size,k=viewer(p);
 if(!st.isFile())throw Error('不是普通文件');
 if(info||k==='external'||k==='image'||k==='pdf')return {size};
 if(k==='video'||k==='audio'){
 const url='dt-media://local/'+randomUUID();
 if(media.size>=256)media.delete(media.keys().next().value!);
 media.set(url,{v,p});return {size,url};
 }
 const zipped=['docx','xlsx','zip'].includes(k);
 if(size>(zipped?32:4)*MiB)throw Error('预览超过大小限制，请使用外部程序打开');
 const data=await fs.readFile(file);
 return zipped?{size,...archive(data,k)}:{size,body:new Uint8Array(data)};
}
