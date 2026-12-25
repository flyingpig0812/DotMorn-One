import {app} from 'electron';
const login=()=>({path:process.execPath,args:[...(app.isPackaged?[]:[app.getAppPath()]),'--dotmorn-one-login']});
export function loginEnabled(){
  if(process.platform!=='win32')return false;
  try {return app.getLoginItemSettings(login()).openAtLogin}catch{return false}
}
export function registerLogin(enabled:boolean){
  if(process.platform!=='win32'||app.commandLine.hasSwitch('user-data-dir'))throw Error('请从正常的 Windows 应用中设置开机启动。');
  app.setLoginItemSettings({...login(),name:'DotMorn One',openAtLogin:enabled});
  if(loginEnabled()!==enabled)throw Error('系统未应用登录启动设置，请检查 Windows 启动应用权限。');
}
