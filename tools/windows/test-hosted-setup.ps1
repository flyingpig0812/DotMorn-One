# 只在一次性 GitHub Windows 托管机测试真实注册、升级和卸载。
param([Parameter(Mandatory)][string]$Assets)
$ErrorActionPreference='Stop'
$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DotTask'
if ($env:RUNNER_KIND -ne 'github-hosted' -or (Test-Path $key)) { throw 'Disposable clean runner required' }
$setup=@(Get-ChildItem -LiteralPath $Assets -Filter '*-Setup.exe')
if (!$setup.Count) { return }
$dir=Join-Path $env:RUNNER_TEMP "DotMorn One 测试-$([guid]::NewGuid())"
function Invoke-TestSetup([string]$File,[string]$Arguments) {
  $proc=Start-Process -FilePath $File -ArgumentList $Arguments -Wait -PassThru -WindowStyle Hidden
  if ($proc.ExitCode) { throw "Setup exit code $($proc.ExitCode)" }
}
$first=$setup[0].FullName
Invoke-TestSetup $first "/S /D=$dir"
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'DotMorn One.lnk'
function Assert-DotMornOneStartIcon([string]$Mode = 'check') {
  $folder = (New-Object -ComObject Shell.Application).Namespace((Split-Path -Parent $shortcut))
  $item = $folder.ParseName((Split-Path -Leaf $shortcut))
  $link = $item.GetLink
  $target = Join-Path $dir 'DotMorn One.exe'
  $expected = Join-Path $dir 'resources\app\dist\desktop\dotmorn-one.ico'
  if ($link.Path -ne $target -or !(Test-Path -LiteralPath $target)) { throw "Wrong launch target: $($link.Path)" }
  $id = $item.ExtendedProperty('System.AppUserModel.ID')
  if ($id -ne 'MyNode.Personal.Notes') { throw "Wrong shortcut identity: $id" }
  if ($Mode -eq 'legacy') {
    $link.SetIconLocation($target, 0)
    $link.Save($shortcut)
    $expected = $target
    $link = $folder.ParseName((Split-Path -Leaf $shortcut)).GetLink
  }
  [string]$icon = ''
  $index = $link.GetIconLocation([ref]$icon)
  Write-Host "$Mode - $icon, $index"
  if ($index -ne 0 -or $icon -ne $expected -or !(Test-Path -LiteralPath $icon)) { throw 'Incorrect Start menu icon' }
}
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path $shortcut)) { throw 'Installation failed' }
Assert-DotMornOneStartIcon
Assert-DotMornOneStartIcon 'legacy'
Set-Content "$dir/personal.md" 'keep'
Invoke-TestSetup $setup[0].FullName '/S'
Assert-DotMornOneStartIcon
if ((Get-ItemProperty $key).DisplayVersion -ne $setup[0].VersionInfo.ProductVersion -or (Get-Content "$dir/personal.md") -ne 'keep') { throw 'Upgrade failed' }
Invoke-TestSetup $setup[0].FullName '/S'
Assert-DotMornOneStartIcon
if ((Get-ItemProperty $key).InstallLocation -ne $dir -or !(Test-Path "$dir/DotMorn One.exe")) { throw 'Reinstall failed' }
Invoke-TestSetup "$dir/Uninstall.exe" '/S'
if ((Test-Path $key) -or (Test-Path $shortcut) -or (Test-Path "$dir/DotMorn One.exe") -or (Get-Content "$dir/personal.md") -ne 'keep') {
  throw 'Uninstall validation failed'
}
