// 保留 UTF-16 偏移与 CRLF，任务写回、块定位与目录共用原文坐标。
export function maskMetadata(source:string, comments=true, yaml=true) {
  const blank=(part:string)=>part.replace(/[^\r\n\ufeff]/g,' ');
  let text=yaml?source.replace(/^\ufeff?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*\r?$/m,(part,index)=>index?part:blank(part)):source;
  if(!comments||!text.includes('%%'))return text;
  return text.replace(/^ {0,3}(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*\r?$|(?![\s\S]))|(\x60+)[^\n]*?\2|(?<!\\)%%[\s\S]*?%%/gm,
    part=>part.startsWith('%%')?blank(part):part);
}
