import test from 'node:test';
import assert from 'node:assert/strict';
import {trayDefaults,trayOptions} from '../src/shared/tray.ts';
test('旧配置和损坏的字段回退到托盘默认值',()=>{
  assert.deepEqual(trayOptions({close:'false',startup:0}),trayDefaults);
  assert.deepEqual(trayOptions(null),trayDefaults);
});
test('Windows 渲染偏好不随托盘开关丢失，旧平台不生成此字段',()=>{
  for(const lowMemory of [true,false]){
    assert.equal(trayOptions({enabled:false,lowMemory}).lowMemory,lowMemory);
  }
  assert.deepEqual(trayOptions({lowMemory:'false'}),trayDefaults);
});
test('禁用托盘后不允许窗口无法恢复',()=>{
  const state=trayOptions({enabled:false,quiet:true,close:true,minimize:true,startup:true});
  assert.ok(!state.close&&!state.minimize&&!state.quiet&&state.startup);
});
