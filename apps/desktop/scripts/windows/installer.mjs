import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir, mkdir, stat, realpath, access } from 'node:fs/promises';
import path from 'node:path';
import { windowsAppId } from '../../src/main/windows-identity.ts';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
if (process.platform !== 'win32' || process.arch !== 'x64' || !/^\d+\.\d+\.\d+$/.test(version))
  throw Error('仅支持 Windows x64');
const input = await realpath(process.argv[2]),
  output = path.resolve(process.argv[3]);
await mkdir(output, { recursive: true });
if (JSON.parse(await readFile(path.join(input, 'resources/app/package.json'), 'utf8')).version !== version)
  throw Error('程序版本不一致');
const filename = 'DotTask-' + version + '-win-x64-Setup.exe',
  dest = path.join(output, filename);
if (
  await access(dest).then(
    () => true,
    () => false,
  )
)
  throw Error('请使用新的输出目录');
const dirs = [],
  files = [];
for (const item of await readdir(input, { recursive: true, withFileTypes: true })) {
  const p = path.relative(input, path.join(item.parentPath, item.name));
  if (item.isSymbolicLink() || /[\r\n"$]/.test(p)) throw Error('不支持的程序文件');
  (item.isDirectory() ? dirs : files).push(p);
}
if (!files.includes('DotTask.exe') || !files.includes('THIRD-PARTY-NOTICES.txt'))
  throw Error('程序目录不完整');
const uninstall = [
  ...files.map((p) => 'Delete "$INSTDIR\\' + p + '"'),
  ...dirs.sort((a, b) => b.length - a.length).map((p) => 'RMDir "$INSTDIR\\' + p + '"'),
].join('\r\n');
const src = String.raw`Unicode true
!include "MUI2.nsh"
!define DOTTASK_ID "@APPID@"
!define MUI_ICON "@ICON@"
!define MUI_UNICON "@ICON@"

Name "DotTask @VERSION@"
OutFile "@OUT@"
InstallDir "$LOCALAPPDATA\Programs\DotTask"
RequestExecutionLevel user
SetCompressor /SOLID zlib
!include "@SHORTCUT@"
ShowInstDetails show
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "DotTask"
VIAddVersionKey "ProductVersion" "@VERSION@"
VIAddVersionKey "FileVersion" "@VERSION@"
VIAddVersionKey "FileDescription" "DotTask Windows x64"
VIAddVersionKey "LegalCopyright" "DotTask"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\DotTask"
InstallDirRegKey HKCU "##REG##" "InstallLocation"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro EnsureClosed
 IfFileExists "$INSTDIR\DotTask.exe" 0 closed
 StrCpy $2 20
retryLock:
 System::Call 'kernel32::CreateFileW(w "$INSTDIR\DotTask.exe",i 0x40000000,i 0,p 0,i 3,i 0,p 0)p.r1'
 StrCmp $1 -1 locked
 System::Call 'kernel32::CloseHandle(p r1)'
 Goto closed
locked:
 IntOp $2 $2 - 1
 IntCmp $2 0 warn
 Sleep 250
 Goto retryLock
warn:
 MessageBox MB_ICONEXCLAMATION|MB_OK "请保存笔记并从托盘完全退出 DotTask，确认目录可写后重试。" /SD IDOK
 Abort
closed:
!macroend

Section "DotTask 程序（仅当前用户）" Core
 SectionIn RO
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dottask-qa" ready
 ReadRegStr $0 HKCU "##REG##" "InstallLocation"
 StrCmp $0 "" fresh
 StrCmp $0 "$INSTDIR" 0 wrong
 IfFileExists "$INSTDIR\.dottask-install" ready
wrong:
 MessageBox MB_OK "升级请选择原安装目录。更换目录请先卸载原程序。" /SD IDOK
 Abort
fresh:
 IfFileExists "$INSTDIR\*.*" 0 ready
 MessageBox MB_OK "请选择空目录或新文件夹，以免覆盖已有内容。" /SD IDOK
 Abort
ready:
 !insertmacro EnsureClosed
 SetOutPath "$INSTDIR"
 SetOverwrite on
 ClearErrors
 File /r "@INPUT@\*.*"
 IfErrors failed
 FileOpen $0 "$INSTDIR\.dottask-install" w
 IfErrors failed
 FileWrite $0 "DotTask @VERSION@"
 FileClose $0
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 IfErrors failed
 IfFileExists "$INSTDIR\.dottask-qa" done
 System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w "$INSTDIR\DotTask.exe", p 0)'
 System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w "$INSTDIR\resources\app\dist\desktop\dottask.ico", p 0)'
 WriteRegStr HKCU "##REG##" "DisplayName" "DotTask"
 WriteRegStr HKCU "##REG##" "DisplayVersion" "@VERSION@"
 WriteRegStr HKCU "##REG##" "DisplayIcon" "$INSTDIR\DotTask.exe"
 WriteRegStr HKCU "##REG##" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "##REG##" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 IfErrors failed
 Goto done
failed:
 Abort "写入失败。请检查空间和权限，关闭程序后重试。"
done:
SectionEnd
Section "开始菜单快捷方式"
 IfFileExists "$INSTDIR\.dottask-qa" skipLink
 !insertmacro DotTaskShortcut "$SMPROGRAMS\DotTask.lnk"
skipLink:
SectionEnd
Section /o "桌面快捷方式"
 IfFileExists "$INSTDIR\.dottask-qa" skipLink
 !insertmacro DotTaskShortcut "$DESKTOP\DotTask.lnk"
skipLink:
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dottask-install" +2
 Abort "安装记录不匹配，未执行卸载。"
 !insertmacro EnsureClosed
 IfFileExists "$INSTDIR\.dottask-qa" remove
 ReadRegStr $0 HKCU "##REG##" "InstallLocation"
 StrCmp $0 "$INSTDIR" +2
 Abort "安装目录不匹配。"
 Delete "$DESKTOP\DotTask.lnk"
 Delete "$SMPROGRAMS\DotTask.lnk"
 DeleteRegKey HKCU "##REG##"
remove:
@CLEAN@
 Delete "$INSTDIR\.dottask-install"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd`;
const script = src
  .replace('@APPID@', windowsAppId)
  .replaceAll('@ICON@', () => path.join(input, 'resources/app/dist/desktop/dottask.ico'))
  .replace('@SHORTCUT@', () => path.resolve('scripts/windows/taskbar-shortcut.nsh'))
  .replaceAll('##REG##', '$' + '{REG}')
  .replaceAll('@VERSION@', version)
  .replace('@OUT@', () => dest)
  .replace('@INPUT@', () => input)
  .replace('@CLEAN@', () => uninstall);
const nsi = path.join(output, 'DotTask.nsi');
await writeFile(nsi, '\ufeff' + script, { flag: 'wx' });
execFileSync(path.resolve('node_modules/@nsis-u/makensis/makensis.exe'), ['/V2', nsi], {
  stdio: 'inherit',
  windowsHide: true,
  timeout: 300000,
});
console.log(filename, (await stat(dest)).size);
