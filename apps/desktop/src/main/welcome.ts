import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validateSegment, Vault } from './vault.ts';

// 只在用户选定的父目录新建一层。示例和正式库都不得合并到已有同名目录。
export async function createLibrary(parent:string, name:string, sample=false) {
  if(typeof name!=='string') throw Error('请填写笔记库名称。');
  const title=name.trim();
  validateSegment(title);
  const dir=path.join(await fs.realpath(parent),title);
  try { await fs.mkdir(dir); }
  catch(error) {
    if((error as NodeJS.ErrnoException).code==='EEXIST') throw Error('已存在同名文件夹，请换一个名称或直接打开。');
    throw error;
  }
  if(sample) {
    const library=await Vault.open(dir);
    await library.create('欢迎使用 DotMorn One', [
      '# 连接知识，付诸行动。', '', '这是一份可自由修改的示例库。按 Ctrl+N 新建笔记，按 Ctrl+O 查找文件。',
      '', '打开 [[接口排查]]，查看代码块与笔记待办。左侧「任务清单」还可以单独新建任务。',
      '', '- [ ] 写下今天想解决的一个问题', '- [ ] 为自己的笔记建立一个本地文件夹', ''
    ].join('\n'));
    await library.create('接口排查', [
      '# 接口排查', '', '## 现象', '演示订单列表只返回了第一条数据。', '',
      '```sql', 'SELECT id, status FROM demo_orders ORDER BY id LIMIT 10;', '```',
      '', '- [ ] 核对分页参数 #项目/示例', '', '返回 [[欢迎使用 DotMorn One]]', ''
    ].join('\n'));
  }
  return dir;
}
