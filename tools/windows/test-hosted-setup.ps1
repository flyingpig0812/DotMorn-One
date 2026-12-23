# 只在一次性 GitHub Windows 托管机测试真实注册、升级和卸载。
param([Parameter(Mandatory)][string]$Assets)
$ErrorActionPreference='Stop'
$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DotTask'
if ($env:RUNNER_KIND -ne 'github-hosted' -or (Test-Path $key)) { throw 'Disposable clean runner required' }
$setup=@(Get-ChildItem -LiteralPath $Assets -Filter '*-Setup.exe')
if (!$setup.Count) { return }
$dir=Join-Path $env:RUNNER_TEMP "DotTask 测试-$([guid]::NewGuid())"
function Invoke-TestSetup([string]$File,[string]$Arguments) {
  $proc=Start-Process -FilePath $File -ArgumentList $Arguments -Wait -PassThru -WindowStyle Hidden
  if ($proc.ExitCode) { throw "Setup exit code $($proc.ExitCode)" }
}
Invoke-TestSetup $setup[0].FullName "/S /D=$dir"
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'DotTask.lnk'
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path $shortcut)) { throw 'Installation failed' }
Set-Content "$dir/personal.md" 'keep'
Invoke-TestSetup $setup[0].FullName '/S'
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path "$dir/DotTask.exe")) { throw 'Reinstall failed' }
Invoke-TestSetup "$dir/Uninstall.exe" '/S'
if ((Test-Path $key) -or (Test-Path $shortcut) -or (Test-Path "$dir/DotTask.exe") -or (Get-Content "$dir/personal.md") -ne 'keep') {
  throw 'Uninstall validation failed'
}
