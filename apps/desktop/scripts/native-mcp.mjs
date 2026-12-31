import {native} from './native-harness.mjs';
import {checkCodex} from './codex-mcp-probe.mjs';
import {checkVSCode} from './vscode-mcp-probe.mjs';
import {writeFile,readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {clients} from '../src/shared/mcp.ts';
await native(async({p,invoke,profile,root,child})=>{
  await p.locator('[data-item="原文.md"]').waitFor();
  const req=(op,data={})=>invoke('mcp:manage',{op,...data});
  assert.equal((await req('status')).policy.enabled,false);
  const policy={root,enabled:true,rights:['notes','create','append'],allow:[],deny:['私人']};
  await assert.rejects(req('save',{policy:{...policy,root:profile}}));
  assert.ok((await req('save',{policy})).ready);
  assert.match((await req('test')).message,/服务可用/);
  const {reports,otherTools}=await req('detect');
  assert.equal(reports.length,clients.length);
  assert.equal(reports.find(r=>r.name==='Qoder CN').status,'未配置');
  assert.equal(reports.find(r=>r.name==='Qoder CN IDE').status,'未检测到');
  assert.equal(otherTools.find(r=>r.name==='TRAE CN').evidence,'profile');
  assert.equal(otherTools.find(r=>r.name==='TRAE').evidence,'none');
  await assert.rejects(req('preview',{action:'install',names:['TRAE CN']}));
  assert.ok(reports.every(r=>r.file.startsWith(profile+path.sep)&&r.snippet.includes('dotmorn-one')));
  const action=async (action,names=clients)=>{
    const options={names,action};
    const rows=(await req('preview',options)).reports;
    assert.ok(rows.every(r=>r.token&&!JSON.stringify(r).includes('保留注释')));
    const {reports}=await req('apply',{...options,tokens:rows.map(r=>r.token)});
    assert.ok(reports.every(r=>r.status==='等待重载'));
  };
  await action('install');
  const qoderFile=reports.find(r=>r.name==='Qoder CN').file;
  const ideFile=reports.find(r=>r.name==='Qoder CN IDE').file;
  const saved=await readFile(qoderFile,'utf8');
  assert.equal(JSON.parse(saved).theme,'local');
  assert.deepEqual(JSON.parse(saved).mcpServers['dotmorn-one'].args,['--stdio']);
  await action('remove',['Qoder CN']);await action('restore',['Qoder CN']);
  assert.equal(await readFile(qoderFile,'utf8'),saved);
  assert.ok(JSON.parse(await readFile(ideFile,'utf8')).mcpServers['dotmorn-one']);
  const custom=reports.find(r=>r.name==='VS Code');
  assert.ok((await readFile(custom.file,'utf8')).includes('保留注释'));
  await action('remove',['VS Code']);await action('restore',['VS Code']);
  const row=reports.find(r=>r.name==='Cursor');
  const config=JSON.parse(await readFile(row.file,'utf8')).mcpServers['dotmorn-one'];
  const connect=async()=>{
    const c=new Client({name:'DotMorn SDK verification',version:'1'});
    await c.connect(new StdioClientTransport({...config,stderr:'inherit'}));
    return c;
  };
  const writing=await connect();
  try{
    await invoke('mcp:editing',root,['原文.md']);
    const refused=await writing.callTool({name:'notes_append',arguments:{path:'原文.md',text:'不应写入'}});
    assert.equal(refused.isError,true);assert.match(refused.content[0].text,/冲突/);
    await invoke('mcp:editing',root,[]);
    const saved=await writing.callTool({name:'notes_append',arguments:{path:'原文.md',text:'桌面在线'}});
    assert.equal(saved.isError,false);assert.ok((await invoke('vault:read','原文.md')).text.includes('桌面在线'));
    assert.ok(!(JSON.stringify((await req('status')).logs)).includes('桌面在线'));
    await req('save',{policy:{...policy,rights:['notes']}});
    assert.ok(!(await writing.listTools()).tools.some(t=>t.name==='notes_append'));
    await req('save',{policy});
  }finally{await writing.close()}
  await p.getByTitle('关闭窗口',{exact:true}).first().click().catch(()=>{});
  for(let i=0;i<100&&child.exitCode===null;i++)await wait(100);
  assert.equal(child.exitCode,0);
  const c=await connect();
  try{
    await checkVSCode(profile,custom.file,config.command);
    await checkCodex(profile,reports.find(r=>r.name==='Codex').file,config.command,(await c.listTools()).tools);
    const result=await c.callTool({name:'notes_create',arguments:{path:'桌面已退出.md',text:'独立服务'}});
    assert.equal(result.isError,false);
    assert.equal(await readFile(path.join(root,'桌面已退出.md'),'utf8'),'独立服务');
    assert.equal((await c.callTool({name:'notes_read',arguments:{path:'私人/机密.md'}})).isError,true);
    assert.equal((await c.callTool({name:'notes_list',arguments:{limit:500}})).isError,true);
  }finally{await c.close()}
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'原文.md'),'初始文本');
  const cn=path.join(profile,'test-home','.qoder-cn');
  await mkdir(cn,{recursive:true});
  await mkdir(path.join(profile,'test-home','.trae-cn'),{recursive:true});
  await writeFile(path.join(cn,'settings.json'),'{"theme":"local"}');
  const dir=path.join(profile,'test-appdata','Code','User');await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'mcp.json'),'{// 保留注释\n"servers": {"other":{"type":"stdio","command":"preserved-other","args":["--dummy"]},},}');
});
console.log('PASS: eight isolated clients, previews, DPAPI backup, active edits, live grants, standalone MCP after desktop exit');
