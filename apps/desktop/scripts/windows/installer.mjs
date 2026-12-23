import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir, mkdir, stat, realpath, access } from 'node:fs/promises';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
if (process.platform !== 'win32' || process.arch !== 'x64' || !/^\d+\.\d+\.\d+$/.test(version))
  throw Error('仅支持 Windows x64');
const input = await realpath(process.argv[2]),
  output = path.resolve(process.argv[3]);
await mkdir(output, { recursive: true });
if (JSON.parse(await readFile(path.join(input, 'resources/app/package.json'), 'utf8')).version !== version)
  throw Error('程序版本不一致');
const filename = 'DotTask-' + version + '-win-x64-setup.exe',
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
Name "DotTask @VERSION@"
OutFile "@OUT@"
InstallDir "$LOCALAPPDATA\Programs\DotTask\@VERSION@"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "DotTask"
VIAddVersionKey "ProductVersion" "@VERSION@"
VIAddVersionKey "FileVersion" "@VERSION@"
VIAddVersionKey "FileDescription" "DotTask Windows x64"
VIAddVersionKey "LegalCopyright" "DotTask"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\DotTask-@VERSION@"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "DotTask 程序（仅当前用户）" Core
 SectionIn RO
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dottask-qa" setup
 StrCmp "$INSTDIR" "$LOCALAPPDATA\Programs\DotTask\@VERSION@" +2
 Abort "请使用默认安装位置。"
 IfFileExists "$INSTDIR\.dottask-@VERSION@" setup
 IfFileExists "$INSTDIR\*.*" 0 setup
 Abort "目录已有其他内容，请先核对。"
setup:
 SetOutPath "$INSTDIR"
 SetOverwrite on
 ClearErrors
 File /r "@INPUT@\*.*"
 IfErrors failed
 FileOpen $0 "$INSTDIR\.dottask-@VERSION@" w
 FileWrite $0 "DotTask @VERSION@"
 FileClose $0
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 IfErrors failed
 IfFileExists "$INSTDIR\.dottask-qa" done
 WriteRegStr HKCU "##REG##" "DisplayName" "DotTask @VERSION@"
 WriteRegStr HKCU "##REG##" "DisplayVersion" "@VERSION@"
 WriteRegStr HKCU "##REG##" "DisplayIcon" "$INSTDIR\DotTask.exe"
 WriteRegStr HKCU "##REG##" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "##REG##" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 Goto done
failed:
 Abort "写入失败。请检查空间和权限，关闭程序后重试。"
done:
SectionEnd
Section "开始菜单快捷方式"
 IfFileExists "$INSTDIR\.dottask-qa" +2
 CreateShortCut "$SMPROGRAMS\DotTask @VERSION@.lnk" "$INSTDIR\DotTask.exe"
SectionEnd
Section /o "桌面快捷方式"
 IfFileExists "$INSTDIR\.dottask-qa" +2
 CreateShortCut "$DESKTOP\DotTask @VERSION@.lnk" "$INSTDIR\DotTask.exe"
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dottask-@VERSION@" +2
 Abort "安装记录不匹配，未执行卸载。"
 IfFileExists "$INSTDIR\.dottask-qa" remove
 ReadRegStr $0 HKCU "##REG##" "InstallLocation"
 StrCmp $0 "$INSTDIR" +2
 Abort "安装目录不匹配。"
 Delete "$DESKTOP\DotTask @VERSION@.lnk"
 Delete "$SMPROGRAMS\DotTask @VERSION@.lnk"
 DeleteRegKey HKCU "##REG##"
remove:
@CLEAN@
 Delete "$INSTDIR\.dottask-@VERSION@"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd`;
const script = src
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
