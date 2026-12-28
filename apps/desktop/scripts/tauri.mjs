import {notices} from './native-notices.mjs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {join,delimiter,resolve} from 'node:path';
import {existsSync} from 'node:fs';
const env={...process.env};
// Use the configured Rust toolchain. An isolated rustup directory may be supplied explicitly.
const root=env.DOTMORN_RUST_HOME;
if(root){
  const bin=join(root,'cargo','bin');
  if(!existsSync(bin)) throw Error('DOTMORN_RUST_HOME 指向的工具链不存在');
  env.CARGO_HOME=join(root,'cargo');
  env.RUSTUP_HOME=join(root,'rustup');
  const key=Object.keys(env).find(k=>k.toUpperCase()==='PATH') ?? 'PATH';
  env[key]=bin+delimiter+env[key];
}
const args=process.argv.slice(2);
const help=args.includes('--help')||args.includes('-h');
if(!help&&['build','dev'].includes(args[0])){
  const targetIndex=args.indexOf('--target');
  const target=targetIndex>=0?args[targetIndex+1]:args.find(s=>s.startsWith('--target='))?.slice(9);
  const release=args[0]==='build'&&!args.includes('--debug');
  const bin=spawnSync('cargo',['build','--locked','-p','dotmorn-mcp',...(release?['--release']:[]),...(target?['--target',target]:[])],{env,stdio:'inherit'});
  if(bin.error)throw bin.error;
  if(bin.status!==0)process.exit(bin.status??1);
  if(release)env.DOTMORN_NOTICES=notices(env,target);
  const isWindows=target?target.includes('windows'):process.platform==='win32';
  env.DOTMORN_MCP_BIN=resolve(env.CARGO_TARGET_DIR||'../../target',target||'',release?'release':'debug','dotmorn-mcp'+(isWindows?'.exe':''));
  if(!existsSync(env.DOTMORN_MCP_BIN))throw Error('独立 MCP 服务未完成构建');
  if(release&&process.platform==='darwin'&&env.APPLE_SIGNING_IDENTITY){
    // Extraction preserves these exact Mach-O bytes. Sign the helper before
    // embedding it in the app, then let the Tauri bundler sign the app.
    const signed=spawnSync('/usr/bin/codesign',['--force','--options','runtime','--timestamp','--sign',env.APPLE_SIGNING_IDENTITY,env.DOTMORN_MCP_BIN],{stdio:'inherit',env});
    if(signed.status!==0)throw Error('MCP 签名失败');
  }
}
if(!help&&['ios','android'].includes(args[0])&&args[1]==='build'){
  // Gradle / Xcode call Cargo in a separate process per architecture.
  const arch=args[0]==='android'
    ?{aarch64:'aarch64-linux-android',armv7:'armv7-linux-androideabi',i686:'i686-linux-android',x86_64:'x86_64-linux-android'}
    :{aarch64:'aarch64-apple-ios','aarch64-sim':'aarch64-apple-ios-sim',x86_64:'x86_64-apple-ios'};
  const targets=args.flatMap(v=>v.replace(/^--target=/,'').split(',')).filter(v=>Object.hasOwn(arch,v));
  for(const name of new Set(targets.length?targets:Object.keys(arch)))notices(env,arch[name]);
}
const cli=createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
const child=spawnSync(process.execPath,[cli,...process.argv.slice(2)],{env,stdio:'inherit'});
if(child.error)throw child.error;
process.exitCode=child.status??1;
