import {readFile,writeFile,stat} from 'node:fs/promises';
import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {filename,versionPattern} from '../src/shared/update.ts';

export async function manifest(directory,version,notes,privateKey,publicKey,native=false){
  const linux=native==='linux';
  const output=linux?'dotmorn-one-tauri-linux.json':native?'dotmorn-one-tauri.json':'dotmorn-one.json';
  if(!versionPattern.test(version)||!privateKey||!publicKey)throw Error('签名配置或版本号缺失');
  const secret=createPrivateKey(privateKey.replaceAll('\\n','\n'));
  const pub=createPublicKey(publicKey.replaceAll('\\n','\n'));
  if(secret.asymmetricKeyType!=='ed25519'||pub.asymmetricKeyType!=='ed25519')throw Error('更新签名需要 Ed25519 密钥');
  const assets=[];
  const files=linux
    ? ['deb','AppImage'].map(extension=>'DotMorn-One-Tauri-'+version+'-linux-x64.'+extension)
    : ['setup','portable','zip'].map(kind=>filename(version,kind).replace(/^DotMorn-One-/,native?'DotMorn-One-Tauri-':'DotMorn-One-'));
  for(const name of files){
    const file=path.join(directory,name);
    const size=(await stat(file)).size;
    if(!size||size>2147483648)throw Error('安装包大小异常');
    const digest=createHash('sha256');
    for await(const chunk of createReadStream(file))digest.update(chunk);
    assets.push({name,size,sha256:digest.digest('hex')});
  }
  const raw=Buffer.from(JSON.stringify({product:'DotMorn One',...(native?{runtime:'tauri'}:{}),version,platform:linux?'linux':'win32',arch:'x64',date:new Date().toISOString(),notes:notes.trim().slice(0,48000),assets},null,2)+'\n');
  const signature=sign(null,raw,secret);
  if(!verify(null,raw,pub,signature))throw Error('签名与客户端公钥不匹配');
  await writeFile(path.join(directory,output),raw,{flag:'wx'});
  await writeFile(path.join(directory,output+'.sig'),signature,{flag:'wx'});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [dir,version,notes]=process.argv.slice(2);
 const flag=process.argv[5];
 if(flag!==undefined&&!['--tauri','--tauri-linux'].includes(flag))throw Error('未知的签名目标');
 const native=flag==='--tauri-linux'?'linux':flag==='--tauri';
 await manifest(dir,version,await readFile(notes,'utf8'),native?process.env.DOTMORN_UPDATE_PRIVATE_KEY:process.env.DOTTASK_UPDATE_PRIVATE_KEY,native?process.env.DOTMORN_UPDATE_PUBLIC_KEY:process.env.DOTTASK_UPDATE_PUBLIC_KEY,native);
}
