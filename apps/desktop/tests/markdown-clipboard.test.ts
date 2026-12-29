import test from 'node:test';
import assert from 'node:assert/strict';
import {copyRange} from '../src/renderer/features/editor/markdown-clipboard.ts';
import {attachmentLink} from '../src/renderer/features/attachments/attachment-link.ts';

test('附件链接按粘贴位置计算，目录和 Markdown 特殊字符正确转义', () => {
  const file = 'Assets/图文/a [1](2)#.txt';
  const encoded = '%E5%9B%BE%E6%96%87/a%20%5B1%5D%282%29%23.txt';
  const label = '[a \\[1\\](2)#.txt]';
  assert.equal(attachmentLink(file), label + '(Assets/' + encoded + ')');
  assert.equal(attachmentLink(file, '工作/二级/文章.md'), label + '(../../Assets/' + encoded + ')');
  assert.equal(attachmentLink(file, 'Assets/笔记.md'), label + '(' + encoded + ')');
  assert.equal(attachmentLink('资料/a.txt', '资料/子/笔记.md'), '[a.txt](../a.txt)');
  assert.equal(attachmentLink('../a b#1.txt', '', '原 [1]'), '[原 \\[1\\]](../a%20b%231.txt)');
});

function part(source:string,fragment=source){
  const start=source.indexOf(fragment);
  assert.ok(start>=0);
  return copyRange(source,start,start+fragment.length);
}

test('部分选中、嵌套样式和链接保留外层标记，直接选中标记时复制原文',()=>{
  for(const [source,fragment,markdown] of [
    ['**仓库管理**','管理','**管理**'],
    ['***加粗斜体***','加粗','***加粗***'],
    ['[接口说明](https://example.com)','接口','[接口](https://example.com)'],
    ['[[目标|别名]]','别名','[[目标|别名]]'],
    ['==高亮==','亮','==亮=='],
    ['<u>划线文字</u>','文字','<u>文字</u>'],
    ['**重点**','**','**'],
    ['~~已删除~~','删除','~~删除~~'],
    ['`const value`','value','`value`']
  ])assert.deepEqual(part(source,fragment),{plain:fragment,markdown});
});

test('跨格式补齐两端，整段源码保持原文',()=>{
  const source='**仓库管理系统** 的 *需求分析*';
  assert.deepEqual(part(source,'管理系统** 的 *需求'),{plain:'管理系统 的 需求',markdown:'**管理系统** 的 *需求*'});
  assert.equal(part(source).markdown,source);
  assert.equal(part('**文字**','*文字*').markdown,'**文字**');
});

test('即时预览复制表格、代码、标题和任务，保留代码中的符号',()=>{
  assert.equal(part('|a|b|\n|-|-|\n|x|y|').plain,'a\tb\nx\ty');
  assert.equal(part('~~~js\n**字面值**\n~~~').plain,'**字面值**');
  assert.equal(part('`==代码==`').plain,'==代码==');
  assert.equal(part('# 标题\n\n- [ ] 任务\n- [x] 完成').plain,'标题\n\n任务\n完成');
});
