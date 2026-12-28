import {Agent as HttpAgent} from 'node:http';
import {Agent as HttpsAgent} from 'node:https';
import {HttpProxyAgent} from 'http-proxy-agent';
import {HttpsProxyAgent} from 'https-proxy-agent';
import {SocksProxyAgent} from 'socks-proxy-agent';

function agents(proxy?:string){
  if(proxy===undefined)return {};
  if(!proxy)return {httpAgent:new HttpAgent({keepAlive:true}),httpsAgent:new HttpsAgent({keepAlive:true})};
  if(proxy.startsWith('socks5:'))return {httpAgent:new SocksProxyAgent(proxy),httpsAgent:new SocksProxyAgent(proxy)};
  return {httpAgent:new HttpProxyAgent(proxy),httpsAgent:new HttpsProxyAgent(proxy)};
}
import {S3Client,ListObjectsV2Command,GetObjectCommand,PutObjectCommand,DeleteObjectCommand,HeadObjectCommand,
  CreateMultipartUploadCommand,UploadPartCommand,AbortMultipartUploadCommand,CompleteMultipartUploadCommand} from '@aws-sdk/client-s3';
import {createReadStream} from 'node:fs';
import type {SyncConfig,SyncKeys} from '../../../../src/shared/sync.ts';
import {safeName,skipFolder,remoteIssue,SyncProblem,type RemoteEntry} from './policy.ts';
import {strong,type Remote} from './remote.ts';

function s3Error(e:unknown){
  if(e instanceof SyncProblem)return e;
  const err=e as {name?:string;$metadata?:{httpStatusCode?:number}};
  if(['InvalidAccessKeyId','SignatureDoesNotMatch','ExpiredToken'].includes(err.name||''))return remoteIssue(401);
  if(['NoSuchBucket','PermanentRedirect','AuthorizationHeaderMalformed'].includes(err.name||''))return new SyncProblem('请核对 S3 服务地址、存储桶和区域。');
  return remoteIssue(err.$metadata?.httpStatusCode||0);
}
const partSize=8*1024**2;
export class S3Remote implements Remote{
  client:S3Client;bucket:string;prefix:string;signal:AbortSignal;
  constructor(c:SyncConfig,k:SyncKeys,signal:AbortSignal,proxy?:string){
    this.bucket=c.bucket;this.prefix=c.prefix?c.prefix+'/':'';this.signal=signal;
    this.client=new S3Client({endpoint:c.endpoint,region:c.region,forcePathStyle:c.pathStyle,
      credentials:{accessKeyId:k.access,secretAccessKey:k.password},maxAttempts:1,followRegionRedirects:false,
      requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',
      requestHandler:{...agents(proxy),connectionTimeout:15000,requestTimeout:120000,throwOnRequestTimeout:true}});
  }
  private options(){return {abortSignal:this.signal}}
  private key(file:string){return {Bucket:this.bucket,Key:this.prefix+safeName(file)}}
  close(){this.client.destroy()}
  async mkdir(dir:string){
    if(!dir)return;
    try{await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:safeName(dir)+'/',Body:Buffer.alloc(0),IfNoneMatch:'*'}),this.options())}
    catch(e){if((e as any)?.$metadata?.httpStatusCode!==412)throw s3Error(e)}
  }
  private async enumerate(folders:boolean){
    const items=new Map<string,RemoteEntry>(),seen=new Set<string>();
    let token:string|undefined;
    do{
      const page=await this.client.send(new ListObjectsV2Command({Bucket:this.bucket,Prefix:this.prefix,
        Delimiter:folders?'/':undefined,ContinuationToken:token,MaxKeys:1000}),this.options()).catch(e=>{throw s3Error(e)});
      if(page.IsTruncated===undefined||page.Prefix!==undefined&&page.Prefix!==this.prefix)
        throw new SyncProblem('S3 列表不完整，已停止同步。');
      for(const p of folders?page.CommonPrefixes||[]:page.Contents||[]){
        const obj=p as {Key?:string;Prefix?:string;ETag?:string;Size?:number};
        const key=folders?obj.Prefix:obj.Key;
        if(!key?.startsWith(this.prefix))throw new SyncProblem('S3 返回非目标前缀，已停止同步。');
        if(!folders&&key.endsWith('/'))continue;
        const name=key.slice(this.prefix.length).replace(/\/$/,'');
        if(name.split('/').some(skipFolder))continue;
        if(folders&&items.has(name))continue;
        if(items.has(name))throw new SyncProblem('S3 分页重复，请重新预览。');
        items.set(safeName(name),{tag:obj.ETag||'',size:obj.Size??NaN,folder:folders});
      }
      token=page.IsTruncated?page.NextContinuationToken:undefined;
      if(page.IsTruncated&&(!token||seen.has(token)))throw new SyncProblem('S3 分页异常，已停止同步。');
      if(token)seen.add(token);
    }while(token);
    return items;
  }
  list(){return this.enumerate(false)}
  async browse(){return [...(await this.enumerate(true)).keys()].map(s=>this.prefix+s)}
  async stat(file:string){
    try{
      const r=await this.client.send(new HeadObjectCommand(this.key(file)),this.options());
      return {tag:strong(r.ETag),size:r.ContentLength??NaN};
    }catch(e){if((e as any)?.$metadata?.httpStatusCode!==404)throw s3Error(e)}
  }
  async read(file:string,tag:string){
    try{
      const r=await this.client.send(new GetObjectCommand({...this.key(file),IfMatch:strong(tag)}),this.options());
      if(!r.Body||r.ETag!==tag)throw remoteIssue(412);
      return r.Body as AsyncIterable<Uint8Array>;
    }catch(e){throw s3Error(e)}
  }
  async write(file:string,source:string|Buffer,size:number,tag?:string){
    const key=this.key(file),condition=tag?{IfMatch:strong(tag)}:{IfNoneMatch:'*'};
    try{
      if(typeof source!=='string'||size<=partSize){
        const r=await this.client.send(new PutObjectCommand({...key,...condition,ContentLength:size,
          Body:typeof source==='string'?createReadStream(source):source}),this.options());
        return strong(r.ETag);
      }
      const {UploadId}=await this.client.send(new CreateMultipartUploadCommand(key),this.options());
      if(!UploadId)throw new SyncProblem('服务不支持分片上传。');
      const upload={...key,UploadId},Parts=[];
      try{
        for(let start=0;start<size;start+=partSize){
          const PartNumber:number=Parts.length+1,end=Math.min(size,start+partSize)-1;
          const r=await this.client.send(new UploadPartCommand({...upload,PartNumber,
            Body:createReadStream(source,{start,end}),ContentLength:end-start+1}),this.options());
          Parts.push({PartNumber,ETag:strong(r.ETag)});
        }
        const done=await this.client.send(new CompleteMultipartUploadCommand({...upload,...condition,MultipartUpload:{Parts}}),this.options());
        return strong(done.ETag);
      }catch(e){
        await this.client.send(new AbortMultipartUploadCommand(upload),{abortSignal:AbortSignal.timeout(10000)}).catch(()=>{});
        throw e;
      }
    }catch(e){throw s3Error(e)}
  }
  async remove(file:string,tag:string){
    await this.client.send(new DeleteObjectCommand({...this.key(file),IfMatch:strong(tag)}),this.options()).catch(e=>{throw s3Error(e)});
  }
}
