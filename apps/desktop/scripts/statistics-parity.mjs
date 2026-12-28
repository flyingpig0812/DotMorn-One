// Both desktop hosts must produce the same figures, including legacy tasks
// without a recorded completion date, project filters and revocations.
import assert from 'node:assert/strict';
export function fixture(){
  const today=new Date().toLocaleDateString('sv-SE');
  return '- [ ] active #项目/开发 📅 '+today+'\n- [x] legacy\n- [x] migrated ✅ '+today;
}

export async function checkStatistics(p,toggle){
  assert.ok(await toggle(true));

  await p.getByRole('button',{name:/^任务清单/}).first().click();
  await p.locator('.task-tools [title="统计"]').click();
  const numbers=p.locator('.st-kpi strong');
  await numbers.first().waitFor();
  assert.deepEqual(await numbers.allTextContents(),['1','1','2']);
  await p.locator('.st-heading .primary').click();await p.getByLabel('关闭',{exact:true}).last().click();
  await p.locator('.st-filters select').first().selectOption('开发');
  await p.waitForFunction(()=>document.querySelectorAll('.st-kpi strong')[2]?.textContent==='1');
  const surfaces=new Set();
  for(const [theme,w] of [['浅紫',1600],['深色',1366],['浅色',820],['跟随系统',1024]]){
    await p.setViewportSize({width:w,height:w===820?600:900});
    await p.locator('.theme-trigger').click();await p.getByRole('menuitemradio',{name:theme,exact:true}).click();
    await p.waitForTimeout(140);
    const m=await p.locator('.st-page').evaluate(el=>[el.clientWidth,el.scrollWidth,getComputedStyle(el.querySelector('.st-card')).backgroundColor]);
    if(process.env.DOTMORN_ONE_STATS_PREVIEW&&theme==='浅紫'){
      await p.locator('.st-page').screenshot({path:process.env.DOTMORN_ONE_STATS_PREVIEW});
    }
    console.log(theme,m);assert.ok(m[1]<=m[0]+1);surfaces.add(m[2]);
    assert.equal(await p.locator('.st-filters select').first().inputValue(),'开发');
  }
  assert.ok(surfaces.size>=2);
  for(const colorScheme of ['dark','light']){
    await p.emulateMedia({colorScheme});
    await p.waitForFunction(v=>document.documentElement.dataset.theme===v,colorScheme);
    assert.equal(await p.locator('.st-filters select').first().inputValue(),'开发');
  }
  await p.locator('.st-heat button').last().click();
  await p.locator('.st-entry').first().waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.st-cover').waitFor({state:'hidden'});
  assert.ok(await toggle(false));
  await p.waitForFunction(()=>document.querySelectorAll('.st-kpi strong')[2]?.textContent==='0');
}
