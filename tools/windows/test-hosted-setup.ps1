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
$first=$setup[0].FullName
if ($setup[0].Name -eq 'DotTask-0.11.0-win-x64-Setup.exe') {
  $first=Join-Path $env:RUNNER_TEMP 'DotTask-0.10.0-win-x64-Setup.exe'
  Invoke-WebRequest -Uri 'https://github.com/flyingpig0812/DotTask/releases/download/v0.10.0/DotTask-0.10.0-win-x64-Setup.exe' -OutFile $first -MaximumRetryCount 3
  if ((Get-FileHash -LiteralPath $first -Algorithm SHA256).Hash -ne 'ba9c60ff441c5a9b2d906442fab10c239fe0df9e020cfe0c274447859fefd1b2') { throw 'Previous release checksum mismatch' }
}
Invoke-TestSetup $first "/S /D=$dir"
if ($first -ne $setup[0].FullName -and (Get-ItemProperty $key).DisplayVersion -ne '0.10.0') { throw 'Unexpected baseline' }
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'DotTask.lnk'
function Assert-DotTaskStartIcon {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
  $icon = Join-Path $dir 'resources\app\dist\desktop\dottask.ico'
  if ($link.TargetPath -ne (Join-Path $dir 'DotTask.exe') -or
      ($link.IconLocation -replace ',\s*0$', '') -ne $icon -or !(Test-Path -LiteralPath $icon)) {
    throw 'Incorrect Start menu icon or launch target'
  }
}
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path $shortcut)) { throw 'Installation failed' }
if ($first -eq $setup[0].FullName) { Assert-DotTaskStartIcon }
$legacyLink = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$legacyLink.IconLocation = "$dir\DotTask.exe,0"
$legacyLink.Save()
Set-Content "$dir/personal.md" 'keep'
Invoke-TestSetup $setup[0].FullName '/S'
Assert-DotTaskStartIcon
if ((Get-ItemProperty $key).DisplayVersion -ne $setup[0].VersionInfo.ProductVersion -or (Get-Content "$dir/personal.md") -ne 'keep') { throw 'Upgrade failed' }
Invoke-TestSetup $setup[0].FullName '/S'
Assert-DotTaskStartIcon
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path "$dir/DotTask.exe")) { throw 'Reinstall failed' }
Invoke-TestSetup "$dir/Uninstall.exe" '/S'
if ((Test-Path $key) -or (Test-Path $shortcut) -or (Test-Path "$dir/DotTask.exe") -or (Get-Content "$dir/personal.md") -ne 'keep') {
  throw 'Uninstall validation failed'
}
