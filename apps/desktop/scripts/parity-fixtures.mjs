// Preserve the reference behavior of the original TypeScript parser.
import {extractKnowledge} from '../src/shared/markdown-knowledge.ts';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const file=new URL('../../../tests/fixtures/knowledge.json',import.meta.url);
const sources=[
  "﻿# 进展 🚀\r\n\r\n- [ ] 修复中文问题 📅 2026-12-10 ⏫ #项目/开发\r\n  - [x] 验证 🧪 ✅ 2026-12-09\r\n\r\n[[发布|周报]] #项目/开发 #日常/验证",
  "---\ntags: [隐藏]\nsummary: |\n  - [x] metadata\n---\n\n- [ ] **粗体** [链接](https://example.org) 📅 2026-02-29\n\n> - [X] 引用任务 🔽 #project/review\n\n%%\n- [ ] 备注\n%%\n```sql\n- [ ] SELECT #略过 [[忽略]]\n```\n\n#tag `#代码` [#无](url) [[首页]]",
  "1. [ ] 检查项目 🔼 #项目/后端_API\n2. [x] 处理接口 <!-- dottask:id=legacy-1;completed=2025-12-30 -->\n\n- [ ] 每月核验 📅 2026-01-31 <!-- mynode-repeat:v1 monthly 31 pending -->\n",
  "# 标签\n\n- [ ] 任务一\n  这里有换行\n\n- [ ] 任务二 #工作\n\n![[封面.png]] [[笔记#第1节|注释]] #SQL #sql #技术/前端\n",
  "普通 [ ] 非任务\n\n\\[[这个不算]] \\#转义\n\n- [X] ✅ 2024-02-29 完成 #Tag\n- [ ] 测试网址 [文档](https://example.org)\n",
  "﻿- [ ] 第一项 🪴\n- [x] 第二项 🧭\n  - [ ] 一层\n    - [ ] 二层\n",
  "# 旧的任务收件箱\n\n- [ ] 设计优化\n  - [ ] #项目/A 子任务一\n  - [x] 子任务二\n- [x] 最后\n"
];
const cases=sources.map(source=>({source,expected:extractKnowledge(source)}));
assert.deepEqual(cases[0].expected.tags,['项目/开发','日常/验证']);
assert.deepEqual(cases[0].expected.links,[{target:'发布',line:6}]);
assert.equal(cases[5].expected.tasks[0].editable,true);
if(process.argv.includes('--record'))await writeFile(file,JSON.stringify(cases,null,2)+'\n');
else assert.deepEqual(JSON.parse(await readFile(file,'utf8')),JSON.parse(JSON.stringify(cases)));
console.log('Verified reference samples',cases.length);
