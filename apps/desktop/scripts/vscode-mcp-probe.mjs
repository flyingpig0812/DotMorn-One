// Exercise VS Code's own JSONC merger in the disposable app-data directory.
// Only a placeholder entry is added. Do not start a chat, extensions or models.
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parse} from 'jsonc-parser';

export async function checkVSCode(profile,file,companion) {
  const cli=process.env.DOTMORN_TEST_VSCODE;
  if(!cli)return;
  assert.equal(process.platform,'win32');
  assert.ok(path.isAbsolute(cli)&&path.basename(cli).toLowerCase()==='code.cmd');
  const home=path.join(profile,'test-home');
  const temp=path.join(home,'tmp');
  const appdata=path.join(profile,'test-appdata');
  const data=path.join(appdata,'Code');
  await mkdir(temp,{recursive:true});
  assert.equal(await realpath(file),await realpath(path.join(data,'User','mcp.json')));
  assert.ok((await realpath(file)).startsWith((await realpath(profile))+path.sep));
  assert.ok((await realpath(companion)).startsWith((await realpath(profile))+path.sep));
  const config=async()=>{
    const errors=[];
    const settings=parse(await readFile(file,'utf8'),errors,{allowTrailingComma:true});
    assert.deepEqual(errors,[]);
    return settings.servers;
  };
  const before=await config();
  assert.deepEqual(before['dotmorn-one'],{type:'stdio',command:companion,args:['--stdio']});
  const env={
    PATHEXT:process.env.PATHEXT,SystemDrive:process.env.SystemDrive,windir:process.env.windir,ProgramFiles:process.env.ProgramFiles,
    Path:process.env.Path,SystemRoot:process.env.SystemRoot,COMSPEC:process.env.ComSpec,
    LOCALAPPDATA:home,APPDATA:appdata,HOME:home,USERPROFILE:home,TEMP:temp,TMP:temp,
    NO_PROXY:'127.0.0.1,localhost',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1',
    TEST_CLI:cli,TEST_PROFILE:data,TEST_EXTENSIONS:path.join(home,'extensions')
  };
  // Windows PowerShell passes quoted JSON to the .cmd wrapper as a single argument.
  const args='& $env:TEST_CLI --user-data-dir $env:TEST_PROFILE --extensions-dir $env:TEST_EXTENSIONS ';
  const call=option=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    args+option+';exit $LASTEXITCODE'],{windowsHide:true,cwd:home,env,timeout:30000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const version=call('--version').match(/\d+\.\d+\.\d+/)?.[0];
  assert.ok(version);
  call("--add-mcp '{\\\"name\\\":\\\"dotmorn-probe\\\",\\\"type\\\":\\\"stdio\\\",\\\"command\\\":\\\"dotmorn-probe\\\"}'");
  const after=await config();
  assert.equal(after['dotmorn-probe']?.command,'dotmorn-probe');
  for(const [name,server] of Object.entries(before))assert.deepEqual(after[name],server);
  console.log('PASS VS Code CLI',version,'parsed and merged the isolated generated MCP configuration');
}
