import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { Nodes } from 'mdast';
import type { Paper } from '../../../src/shared/transfer.ts';
import { relativeTarget } from './references.ts';

export const plain = (text: string) =>
  text.replace(
    /(?:file:\/\/\/|[A-Za-z]:[\\/]|\\\\|\/(?:home|Users|private|var|etc|mnt|Volumes|opt|tmp)\/)[^\s"'<>]+/gi,
    '[已省略本机路径]',
  );
const escape = (s: string) =>
  plain(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function printPage(file: string, source: string, images: Map<string, string>, paper: Paper) {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source);
  function render(n: Nodes): string {
    const inside = 'children' in n ? n.children.map(render).join('') : '';
    switch (n.type) {
      case 'root':
        return inside;
      case 'image': {
        const target = relativeTarget(file, n.url),
          src = target && images.get(target.path);
        return src ? '<img alt="' + escape(n.alt || '') + '" src="' + src + '">' : '[图片未包含]';
      }
      case 'heading':
        return '<h' + n.depth + '>' + inside + '</h' + n.depth + '>';
      case 'paragraph':
        return '<p>' + inside + '</p>';
      case 'text':
        return escape(n.value);
      case 'html':
        return /^<!--\s*mynode-/i.test(n.value) ? '' : escape(n.value);
      case 'inlineCode':
        return '<code>' + escape(n.value) + '</code>';
      case 'code':
        return '<pre><code>' + escape(n.value) + '</code></pre>';
      case 'list':
        return n.ordered ? '<ol>' + inside + '</ol>' : '<ul>' + inside + '</ul>';
      case 'listItem':
        return '<li>' + (n.checked === true ? '☑ ' : n.checked === false ? '☐ ' : '') + inside + '</li>';
      case 'link':
      case 'linkReference':
        return inside;
      case 'imageReference':
        return '[图片未包含]';
      case 'thematicBreak':
        return '<hr>';
      case 'break':
        return '<br>';
      case 'strong':
        return '<strong>' + inside + '</strong>';
      case 'emphasis':
        return '<em>' + inside + '</em>';
      case 'delete':
        return '<del>' + inside + '</del>';
      case 'blockquote':
        return '<blockquote>' + inside + '</blockquote>';
      case 'table':
        return (
          '<table><thead>' +
          render(n.children[0]) +
          '</thead><tbody>' +
          n.children.slice(1).map(render).join('') +
          '</tbody></table>'
        );
      case 'tableRow':
        return '<tr>' + inside + '</tr>';
      case 'tableCell':
        return '<td>' + inside + '</td>';
      default:
        return inside;
    }
  }
  const css =
    '@page{size:' +
    paper.size +
    ';margin:' +
    paper.margin +
    'mm}body{background:white;color:#222;font:11pt/1.65 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere;margin:0}' +
    '@media screen{body{max-width:180mm;margin:auto;padding:7mm}}pre,code{font:10pt/1.65 Consolas,monospace;background:#f4f4f5}pre{padding:10px;white-space:' +
    (paper.wrap ? 'pre-wrap' : 'pre') +
    ';overflow:auto}img{max-width:100%;max-height:235mm}h1,h2,h3,h4{break-after:avoid}table{border-collapse:collapse;table-layout:fixed;width:100%}thead{font-weight:bold}tr,img{break-inside:avoid}td{border:1px solid #aaa;padding:5px}li>p{display:inline}blockquote{border-left:3px solid #bbb;padding-left:12px}';
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>DotMorn One</title><style>' +
    css +
    '</style><body>' +
    render(tree) +
    '</body></html>'
  );
}
