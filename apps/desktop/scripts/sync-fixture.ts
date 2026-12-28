// 仅绑定 IPv4 回环，协议测试不依赖真实账号，也不会向公网发请求。
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import type {AddressInfo} from 'node:net';
const etag=(b:Buffer)=>'"'+createHash('sha256').update(b).digest('hex')+'"';
const xml=(v:string)=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export async function mockStorage(){
  const files=new Map<string,Buffer>(),requests:string[]=[],dirs=new Set(['','DotMorn-One']);
  const errors={status:0,drop:false,delay:0,weak:false,weakHeads:0,omitPutTag:false,swapWrite:false,unsafeDelete:false,ignoreConditions:false,brokenList:false,failAfter:0};
  const parts=new Map<number,Buffer>();
  let writes=0;
  function put(name:string,content:Buffer|string){
    const key='DotMorn-One/'+name;
    for(let i=1;i<key.split('/').length;i++)dirs.add(key.split('/').slice(0,i).join('/'));
    files.set(key,Buffer.from(content));
  }
  const server=createServer(async(req,res)=>{
    const u=new URL(req.url!,'http://127.0.0.1'),q=u.searchParams;
    const s3=u.pathname.startsWith('/bucket'),path=decodeURIComponent(u.pathname.replace(/^\/(bucket\/?|dav\/?)/,'')).replace(/\/$/,'');
    const method=req.method!;
    requests.push(method+' '+path);
    if(errors.drop){req.socket.destroy();return}
    if(errors.delay)await new Promise(ok=>setTimeout(ok,errors.delay));
    const data:Buffer[]=[];
    try{for await(const part of req)data.push(part)}catch{return}
    const body=Buffer.concat(data);
    const end=(code:number,body:string|Buffer='')=>{
      res.statusCode=code;
      if(typeof body==='string'&&body.startsWith('<'))res.setHeader('Content-Type','application/xml');
      res.end(body);
    };
    if(errors.status)return end(errors.status);
    if(!req.headers.authorization?.startsWith(s3?'AWS4-HMAC-SHA256':'Basic '))return end(401);
    if(method==='PROPFIND'){
      if(!dirs.has(path))return end(404);
      if(req.headers.depth!=='1')return end(400);
      const items=[path,...[...dirs,...files.keys()].filter(k=>k!==path&&k.split('/').slice(0,-1).join('/')===path)];
      const rows=items.map(k=>{
        const b=files.get(k);
        const prop=b?'<d:resourcetype/><d:getcontentlength>'+b.length+'</d:getcontentlength><d:getetag>'+(errors.weak?'W/':'')+xml(etag(b))+'</d:getetag>':'<d:resourcetype><d:collection/></d:resourcetype>';
        return '<d:response><d:href>/dav/'+k.split('/').map(encodeURIComponent).join('/')+(b?'':'/')+'</d:href><d:propstat><d:prop>'+prop+'</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
      });
      return end(207,errors.brokenList?'<invalid>':'<d:multistatus xmlns:d="DAV:">'+rows.join('')+'</d:multistatus>');
    }
    if(method==='MKCOL'){
      if(dirs.has(path))return end(405);
      dirs.add(path);return end(201);
    }
    if(s3&&q.has('list-type')){
      const prefix=q.get('prefix')||'',start=Number(q.get('continuation-token')||0),folders=q.get('delimiter');
      const all=[...files.keys()].filter(n=>n.startsWith(prefix)),rows=all.slice(start,start+2).map(n=>{
        if(folders&&n.slice(prefix.length).includes('/'))return '<CommonPrefixes><Prefix>'+xml(prefix+n.slice(prefix.length).split('/')[0]+'/')+'</Prefix></CommonPrefixes>';
        const b=files.get(n)!;
        return '<Contents><Key>'+xml(n)+'</Key><Size>'+b.length+'</Size><ETag>'+xml(etag(b))+'</ETag></Contents>';
      });
      const next=all.length>start+2;
      return end(200,'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Prefix>'+xml(prefix)+'</Prefix><IsTruncated>'+next+'</IsTruncated>'+
        (next?'<NextContinuationToken>'+(start+2)+'</NextContinuationToken>':'')+rows.join('')+'</ListBucketResult>');
    }
    if(q.has('uploads')){parts.clear();return end(200,'<InitiateMultipartUploadResult><UploadId>test</UploadId></InitiateMultipartUploadResult>')}
    if(q.has('partNumber')){parts.set(Number(q.get('partNumber')),body);res.setHeader('ETag',etag(body));return end(200)}
    if(method==='DELETE'&&q.has('uploadId')){parts.clear();return end(204)}
    const current=files.get(path);
    if(!errors.ignoreConditions&&!(method==='DELETE'&&errors.unsafeDelete)&&(current&&req.headers['if-none-match']==='*'||req.headers['if-match']&&(!current||req.headers['if-match']!==etag(current))))return end(412);
    if(method==='HEAD'||method==='GET'){
      if(!current)return end(404);
      const weak=method==='HEAD'&&errors.weakHeads>0;
      if(weak)errors.weakHeads--;
      res.setHeader('Content-Length',current.length);res.setHeader('ETag',(weak?'W/':'')+etag(current));
      return end(200,current);
    }
    if(method==='DELETE'){
      files.delete(path);return end(204);
    }
    if(method==='PUT'||q.has('uploadId')){
      if(!path.endsWith('.tmp')&&errors.failAfter&&++writes>errors.failAfter)return end(503);
      const data=q.has('uploadId')?Buffer.concat([...parts.values()]):body;
      files.set(path,errors.swapWrite&&!path.endsWith('.tmp')?Buffer.alloc(data.length,0x61):data);
      if(!errors.omitPutTag)res.setHeader('ETag',etag(data));
      if(method==='POST')return end(200,'<CompleteMultipartUploadResult><ETag>'+xml(etag(data))+'</ETag></CompleteMultipartUploadResult>');
      return end(s3?200:201);
    }
    end(400);
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  return {files,put,requests,errors,endpoint,close:()=>{server.closeAllConnections();server.close()}};
}
