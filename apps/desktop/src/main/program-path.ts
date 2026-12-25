import { app } from 'electron';
import path from 'node:path';

// 单文件版的 Electron 内核在临时目录，仅启动器路径能用于重启或系统通知。
export function programPath() {
  const launcher = process.env.DOTMORN_ONE_PORTABLE_EXE || process.env.DOTTASK_PORTABLE_EXE;
  if (app.isPackaged && launcher && path.isAbsolute(launcher) && path.extname(launcher).toLowerCase() === '.exe') {
    return launcher;
  }
  return process.execPath;
}
