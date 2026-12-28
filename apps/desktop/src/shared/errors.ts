export function errorMessage(error: unknown, fallback?: string) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '')
    : (fallback ?? String(error));
}

export function describe(error: unknown) {
  if (error instanceof Error) {
    if (/EEXIST/.test(error.message)) return '该名称已存在，请使用另一个名称。';
    if (/EPERM|EACCES|EBUSY/.test(error.message)) return '文件暂时无法写入，请检查权限或是否被其他程序占用。';
  }
  return errorMessage(error);
}
