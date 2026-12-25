import { execFileSync } from 'node:child_process';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Data } from 'resedit';

// 只封装本次构建的应用目录。启动器等待主进程退出，NSIS 随后释放本次临时目录。
export async function buildPortable({target, productName, version, icons}) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || productName !== 'DotMorn One' || process.arch !== 'x64') {
    throw new Error('单文件构建仅支持 Windows x64 DotMorn One 正式版本。');
  }
  const output = path.resolve('release', 'DotMorn-One-' + version + '-portable');
  const stage = target + '-launcher';
  await mkdir(stage);
  const icon = new Data.IconFile();
  icon.icons = icons.map(data => ({ data }));
  await writeFile(path.join(stage,'portable.ico'), Buffer.from(icon.generate()));
  const nsi = path.join(stage,'portable.nsi');
  // 在临时构建目录中引用相对路径，避免用户目录中的空格或特殊字符影响 NSIS。
  const script = String.raw`Unicode true
!include "FileFunc.nsh"
Name "DotMorn One"
OutFile "DotMorn One.exe"
Icon "portable.ico"
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
SetCompressor /SOLID zlib
SetDatablockOptimize off
VIProductVersion "${version}.0"
VIAddVersionKey "ProductName" "DotMorn One"
VIAddVersionKey "FileDescription" "DotMorn One · 本地笔记与任务清单"
VIAddVersionKey "FileVersion" "${version}.0"
VIAddVersionKey "ProductVersion" "${version}"
VIAddVersionKey "LegalCopyright" "DotMorn One"
Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\app"
  ClearErrors
  File /r "..\@APP@\*.*"
  IfErrors failed
  System::Call 'kernel32::SetEnvironmentVariable(t "DOTMORN_ONE_PORTABLE_EXE", t "$EXEPATH")i.r1'
  ${'$'}{GetParameters} $R0
  ClearErrors
  ExecWait '"$PLUGINSDIR\app\DotMorn One.exe" $R0' $0
  IfErrors failed
  SetOutPath "$TEMP"
  SetErrorLevel $0
  Goto done
failed:
  SetOutPath "$TEMP"
  MessageBox MB_OK|MB_ICONSTOP "无法启动 DotMorn One，请检查临时目录和磁盘空间。"
  SetErrorLevel 1
done:
SectionEnd
`.replace('@APP@',path.basename(target));
  await writeFile(nsi,'\ufeff'+script);
  execFileSync(path.resolve('node_modules/@nsis-u/makensis/makensis.exe'), ['/V2', nsi], {
    cwd:stage, stdio:'inherit', windowsHide:true, timeout:300000,
  });
  const launcher = path.join(stage, 'DotMorn One.exe');
  if (!(await stat(launcher)).size) throw new Error('单文件构建为空。');
  // 重复构建保留既有成品，避免覆盖正在使用的程序。
  const dest = await mkdir(output).then(() => output, async error => {
    if (error.code !== 'EEXIST') throw error;
    const alternative = target + '-portable';
    await mkdir(alternative);
    return alternative;
  });
  const executable = path.join(dest, 'DotMorn One.exe');
  await rename(launcher, executable);
  console.log(executable);
}
