// Run isolated WebView2 tests serially. The clipboard, single-instance lock,
// hotkeys, and native tray belong to the user's desktop session.
import {spawnSync} from 'node:child_process';
import {mkdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=fileURLToPath(new URL('..',import.meta.url));
const app=resolve(root,'apps/desktop');
// Picker and update scenarios require debug-only hooks.
const out=resolve(root,process.env.CARGO_TARGET_DIR||'target','debug');
const preview=resolve(out,'dotmorn-one.exe');
const mcp=resolve(out,'dotmorn-mcp.exe');
if(process.platform!=='win32')throw Error('Use Windows x64 with WebView2 for this suite');
mkdirSync(resolve(root,'.verify'),{recursive:true});
const failures=[];
function run(bin,args,cwd=root,collect=false){
  console.log('\n>',bin,...args);
  const task=spawnSync(bin,args,{cwd,stdio:'inherit',timeout:10*60*1000});
  if(collect && (task.error || task.status!==0)){
    console.error('Failed',args[0],task.error?.message??task.status);
    failures.push(args[0]);
    return;
  }
  if(task.error)throw task.error;
  if(task.status!==0)process.exit(task.status??1);
}
if(!process.argv.includes('--built')){
  run(process.execPath,[process.env.npm_execpath,'--prefix','apps/desktop','run','build:web']);
  run('cargo',['build','--locked','-p','dotmorn-mcp']);
  run('cargo',['build','--locked','-p','dotmorn-one','--features','custom-protocol']);
}
if(!existsSync(preview)||!existsSync(mcp))throw Error('Build the native binaries before running --built');
run(process.execPath,['scripts/mcp-contract.mjs'],app);
run(process.execPath,['scripts/mcp-smoke.mjs',mcp],app);
const suites=[
  'smoke','isolation','vault','index','tree','knowledge','markdown','statistics','task-pages','panes','mcp','sync',
  'portable','git','tray','rendering','dpi','memory','reminders','notification','clipboard','transfer','association','updates','profiles',
];
// Hosted runs should retain diagnostics from every independent suite, while
// still failing the job if any process failed, crashed or timed out.
for(const suite of suites)run(process.execPath,['scripts/native-'+suite+'.mjs',preview],app,process.argv.includes('--all'));
if(failures.length)throw Error('Failed Windows suites: '+failures.join(', '));
console.log('\nVerified '+suites.length+' native Windows suites and both MCP tests');
