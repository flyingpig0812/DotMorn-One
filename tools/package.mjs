import {spawnSync} from 'node:child_process';

const platform={win32:'windows',darwin:'macos',linux:'linux'}[process.platform];
if(!platform)throw Error('Unsupported build host: '+process.platform);
const task=spawnSync(process.execPath,[process.env.npm_execpath,'run','package:'+platform],{stdio:'inherit'});
if(task.error)throw task.error;
process.exitCode=task.status??1;
