export type NetworkSettings = {
  mode: 'auto' | 'system' | 'direct' | 'custom';
  proxy: string;
  bypassLocal: boolean;
};
export type RouteTest = {route:string; ok:boolean; detail:string; ms:number};
export const defaults:NetworkSettings={mode:'auto',proxy:'',bypassLocal:true};

export function validateNetwork(value:NetworkSettings):NetworkSettings {
  if(!value || !['auto','system','direct','custom'].includes(value.mode)
    || typeof value.bypassLocal!=='boolean'||typeof value.proxy!=='string') throw Error('网络设置无效');
  const proxy=value.mode==='custom'?value.proxy.trim():'';
  if(value.mode==='custom'){
    try {
      if(proxy.length>512||! /^(https?|socks5):\/\/(?:\[[a-f\d:]+\]|[a-z\d._-]+):\d{1,5}$/i.test(proxy)
        || Number(proxy.slice(proxy.lastIndexOf(':')+1))<1 || !new URL(proxy).hostname) throw Error();
    } catch {throw Error('请填写有效的 HTTP、HTTPS 或 SOCKS5 代理地址和端口，不含账号或密码。')}
  }
  return {mode:value.mode,proxy,bypassLocal:value.bypassLocal};
}
