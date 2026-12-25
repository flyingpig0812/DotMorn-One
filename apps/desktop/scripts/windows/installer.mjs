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
const filename = 'DotMorn-One-' + version + '-win-x64-Setup.exe',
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
if (!files.includes('DotMorn One.exe') || !files.includes('THIRD-PARTY-NOTICES.txt'))
  throw Error('程序目录不完整');
const uninstall = [
  ...files.map((p) => 'Delete "$INSTDIR\\' + p + '"'),
  ...dirs.sort((a, b) => b.length - a.length).map((p) => 'RMDir "$INSTDIR\\' + p + '"'),
].join('\r\n');
const src = String.raw`Unicode true
!include "MUI2.nsh"
!define DOTMORN_ONE_ID "@APPID@"
!define MUI_ICON "@ICON@"
!define MUI_UNICON "@ICON@"

Name "DotMorn One @VERSION@"
OutFile "@OUT@"
InstallDir "$LOCALAPPDATA\Programs\DotMorn One"
RequestExecutionLevel user
SetCompressor /SOLID zlib
!include "@SHORTCUT@"
ShowInstDetails show
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "DotMorn One"
VIAddVersionKey "ProductVersion" "@VERSION@"
VIAddVersionKey "FileVersion" "@VERSION@"
VIAddVersionKey "FileDescription" "DotMorn One Windows x64"
VIAddVersionKey "LegalCopyright" "DotMorn One"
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
 StrCpy $R9 "$INSTDIR\DotMorn One.exe"
checkLock:
 IfFileExists "$R9" 0 checked
 StrCpy $2 20
retryLock:
 System::Call 'kernel32::CreateFileW(w "$R9",i 0x40000000,i 0,p 0,i 3,i 0,p 0)p.r1'
 StrCmp $1 -1 locked
 System::Call 'kernel32::CloseHandle(p r1)'
 Goto checked
locked:
 IntOp $2 $2 - 1
 IntCmp $2 0 warn
 Sleep 250
 Goto retryLock
warn:
 MessageBox MB_ICONEXCLAMATION|MB_OK "请保存笔记并从托盘完全退出 DotMorn One，确认目录可写后重试。" /SD IDOK
 Abort
checked:
 StrCmp $R9 "$INSTDIR\DotTask.exe" closed
 StrCpy $R9 "$INSTDIR\DotTask.exe"
 Goto checkLock
closed:
!macroend

Section "DotMorn One 程序（仅当前用户）" Core
 SectionIn RO
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dotmorn-one-qa" ready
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
 ; Only maintain the previous launcher for an identified installation.
 StrCpy $R8 "DotMorn One"
 IfFileExists "$INSTDIR\DotTask.exe" 0 extract
 FileOpen $0 "$INSTDIR\.dottask-install" r
 IfErrors failed
 FileRead $0 $1
 FileClose $0
 StrCpy $1 $1 8
 StrCmp $1 "DotTask " 0 failed
 StrCpy $R8 "DotTask"
extract:
 SetOutPath "$INSTDIR"
 SetOverwrite on
 ClearErrors
 File /r "@INPUT@\*.*"
 IfErrors failed
 StrCmp $R8 "DotTask" 0 writeMarker
 ; The old updater restarts the original filename after checking its marker.
 Delete "$INSTDIR\DotTask.exe"
 IfErrors failed
 System::Call 'kernel32::CreateHardLinkW(w "$INSTDIR\DotTask.exe", w "$INSTDIR\DotMorn One.exe", p 0)i.r1'
 StrCmp $1 0 0 writeMarker
 System::Call 'kernel32::CopyFileW(w "$INSTDIR\DotMorn One.exe", w "$INSTDIR\DotTask.exe", i 1)i.r1'
 StrCmp $1 0 failed
writeMarker:
 FileOpen $0 "$INSTDIR\.dottask-install" w
 IfErrors failed
 FileWrite $0 "$R8 @VERSION@"
 FileClose $0
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 IfErrors failed
 IfFileExists "$INSTDIR\.dotmorn-one-qa" done
 System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w "$INSTDIR\DotMorn One.exe", p 0)'
 System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x5, w "$INSTDIR\resources\app\dist\desktop\dotmorn-one.ico", p 0)'
 WriteRegStr HKCU "##REG##" "DisplayName" "DotMorn One"
 WriteRegStr HKCU "##REG##" "DisplayVersion" "@VERSION@"
 WriteRegStr HKCU "##REG##" "DisplayIcon" "$INSTDIR\DotMorn One.exe"
 WriteRegStr HKCU "##REG##" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "##REG##" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 IfErrors failed
 StrCmp $R8 "DotTask" 0 done
 ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DotTask"
 StrCmp $0 '"$INSTDIR\DotTask.exe" --dottask-login' 0 done
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DotMorn One" '"$INSTDIR\DotMorn One.exe" --dotmorn-one-login'
 IfErrors done
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DotTask"
 Goto done
failed:
 Abort "写入失败。请检查空间和权限，关闭程序后重试。"
done:
SectionEnd
Section "开始菜单快捷方式"
 IfFileExists "$INSTDIR\.dotmorn-one-qa" skipLink
 !insertmacro DotMornOneShortcut "$SMPROGRAMS\DotMorn One.lnk"
skipLink:
SectionEnd
Section /o "桌面快捷方式"
 IfFileExists "$INSTDIR\.dotmorn-one-qa" skipLink
 !insertmacro DotMornOneShortcut "$DESKTOP\DotMorn One.lnk"
skipLink:
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 IfFileExists "$INSTDIR\.dottask-install" +2
 Abort "安装记录不匹配，未执行卸载。"
 !insertmacro EnsureClosed
 IfFileExists "$INSTDIR\.dotmorn-one-qa" remove
 ReadRegStr $0 HKCU "##REG##" "InstallLocation"
 StrCmp $0 "$INSTDIR" +2
 Abort "安装目录不匹配。"
 Delete "$DESKTOP\DotMorn One.lnk"
 Delete "$SMPROGRAMS\DotMorn One.lnk"
 DeleteRegKey HKCU "##REG##"
remove:
 FileOpen $0 "$INSTDIR\.dottask-install" r
 FileRead $0 $1
 FileClose $0
 StrCpy $1 $1 8
 StrCmp $1 "DotTask " 0 +2
 Delete "$INSTDIR\DotTask.exe"
@CLEAN@
 Delete "$INSTDIR\.dottask-install"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd`;
const script = src
  .replace('@APPID@', windowsAppId)
  .replaceAll('@ICON@', () => path.join(input, 'resources/app/dist/desktop/dotmorn-one.ico'))
  .replace('@SHORTCUT@', () => path.resolve('scripts/windows/taskbar-shortcut.nsh'))
  .replaceAll('##REG##', '$' + '{REG}')
  .replaceAll('@VERSION@', version)
  .replace('@OUT@', () => dest)
  .replace('@INPUT@', () => input)
  .replace('@CLEAN@', () => uninstall);
const nsi = path.join(output, 'DotMorn One.nsi');
await writeFile(nsi, '\ufeff' + script, { flag: 'wx' });
execFileSync(path.resolve('node_modules/@nsis-u/makensis/makensis.exe'), ['/V2', nsi], {
  stdio: 'inherit',
  windowsHide: true,
  timeout: 300000,
});
console.log(filename, (await stat(dest)).size);
