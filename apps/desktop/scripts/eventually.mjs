import {setTimeout as delay} from 'node:timers/promises';

// The Playwright version used here checks truthiness before resolving a page
// predicate. Explicitly await each result so Promise<false> never ends a wait.
export async function eventually(page,predicate,argument,options={}){
  const deadline=performance.now()+(options.timeout??30000);
  do {
    if(await page.evaluate(predicate,argument))return;
    await delay(options.polling??50);
  }while(performance.now()<deadline);
  throw Error('Waiting for an asynchronous page condition timed out: '+String(predicate).slice(0,180));
}
