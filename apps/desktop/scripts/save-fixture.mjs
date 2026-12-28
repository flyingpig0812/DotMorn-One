import {setTimeout as delay} from 'node:timers/promises';

export async function until(test,what,seconds=9){
  const stop=Date.now()+seconds*1000;
  while(Date.now()<stop){if(await test())return;await delay(60)}
  throw Error('未达到预期：'+what);
}
