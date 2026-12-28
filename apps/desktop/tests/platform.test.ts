import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {domains,bindPlatform} from '../src/platform/domains.ts';
import {createDesktopApi,type Transport} from '../src/platform/transport.ts';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/platform-v0131.json',import.meta.url),'utf8'));
test('0.13.1 desktop bridge preserves every request and event, without exposing IPC to pages',()=>{
  const source=readFileSync(new URL('../src/platform/transport.ts',import.meta.url),'utf8');
  const matches=(pattern:RegExp)=>Array.from(source.matchAll(pattern),m=>m[1]).sort();
  assert.deepEqual(matches(/ipc\.invoke\('([^']+)'/g),fixture.requests);
  assert.deepEqual(matches(/ipc\.on\('([^']+)'/g),fixture.events);
  assert.deepEqual(matches(/ipc\.send\('([^']+)'/g),fixture.send);
  const main=readFileSync(new URL('../src/main/main.ts',import.meta.url),'utf8');
  assert.deepEqual(Array.from(main.matchAll(/(?<![\w.])handle\('([^']+)'/g),m=>m[1]).sort(),fixture.requests);
});
test('domain adapter forwards revisions, Unicode text and event cleanup',async()=>{
  const calls:unknown[][]=[];
  const listeners=new Map<string,(e:unknown,...args:any[])=>void>();
  const wire:Transport={
    async invoke<T>(op:string,...args:unknown[]){calls.push([op,...args]);return true as T},
    send:channel=>calls.push([channel]),
    on:(key,handler)=>listeners.set(key,handler),
    removeListener:(key,handler)=>{assert.equal(handler,listeners.get(key));listeners.delete(key)},
  };
  const api=createDesktopApi(wire,true);
  assert.deepEqual(Object.keys(api).sort(),Object.values(domains).flat().sort());
  const p=bindPlatform(api);
  await p.vault.save('文.md','🚀','rev','test',true);
  assert.deepEqual(calls,[['vault:save','文.md','🚀','rev','test',true]]);
  let changed='';
  const stop=p.library.onIndexChanged(v=>changed=v);
  listeners.get('knowledge:changed')!(null,'test');
  stop();
  assert.equal(changed,'test');assert.equal(listeners.size,0);
  assert.equal(createDesktopApi(wire,false).windowControls,undefined);
});
