import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import type {Kind,Status} from '../shared/update.ts';

export async function packageKind(packaged:boolean,exe:string,launcher:string):Promise<Kind>{
  if(!packaged)return 'dev';
  if(process.platform!=='win32'||process.arch!=='x64')return 'unknown';
  if(launcher!==exe){
    const file=await fs.lstat(launcher).catch(()=>null);
    return file?.isFile()&&!file.isSymbolicLink()&&path.basename(path.dirname(exe))==='app'?'portable':'unknown';
  }
  const folder=path.dirname(exe);
  const marker=await fs.readFile(path.join(folder,'.dottask-install'),'utf8').catch(()=>'');
  if(/^(DotMorn One|DotTask) /.test(marker))return 'setup';
  return /^(DotMorn One|DotTask) /.test(await fs.readFile(path.join(folder,'RELEASE.txt'),'utf8').catch(()=>''))?'zip':'unknown';
}
export async function prepareHelper(profile:string,program:string,state:Status,file:string){
  if(!['setup','portable','zip'].includes(state.kind)||!state.release)throw Error('当前环境不支持自动安装');
  const root=path.join(profile,'updates'),dir=path.join(root,randomUUID());
  const destination=state.kind==='zip'?path.dirname(path.dirname(program)):path.dirname(program);
  await fs.access(destination,fs.constants.W_OK);
  const disk=await fs.statfs(destination);
  if(disk.bavail*disk.bsize<state.release.asset.size*4)throw Error('安装目录可用空间不足');
  await fs.mkdir(dir);
  const helper=path.join(dir,'update.ps1');
  await fs.copyFile(path.join(__dirname,'update.ps1'),helper,fs.constants.COPYFILE_EXCL);
  const job={program,package:file,sha256:state.release.asset.sha256,version:state.release.version,kind:state.kind,restart:state.prefs.restart};
  await fs.writeFile(path.join(dir,'job.json'),JSON.stringify(job),{flag:'wx',flush:true});
  return async()=>{
    const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    // 仅传递数字进程号，脚本路径由工作目录确定，避免含空格的用户路径被拆分。
    const args='-NoProfile -NonInteractive -File .\\update.ps1 -ParentId '+process.pid;
    const start="Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -ArgumentList '"+args+"'";
    const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',start],{cwd:dir,windowsHide:true,stdio:'ignore'});
    await once(child,'spawn');child.unref();
    for(let i=0;i<100&&!child.exitCode;i++){
      if(await fs.stat(path.join(dir,'ready')).catch(()=>null)){
        await fs.writeFile(path.join(root,'handoff.json'),JSON.stringify({id:path.basename(dir),version:job.version}),{flush:true});
        await fs.writeFile(path.join(dir,'confirmed'),'ok',{flag:'wx',flush:true});return;
      }
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error('升级辅助程序未能启动，请检查系统脚本策略或手动安装');
  };
}

export async function confirmStartup(profile:string,current:string){
 const root=path.join(profile,'updates');
 const receipt=JSON.parse(await fs.readFile(path.join(root,'handoff.json'),'utf8'));
 if(receipt.version===current&&/^[a-f0-9-]{36}$/.test(receipt.id))
   await fs.writeFile(path.join(root,receipt.id,'started'),'ok',{flag:'wx'});
}
