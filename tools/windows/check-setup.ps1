# By default this only inspects the generated NSIS input. Actual installation is
# allowed only in the disposable GitHub-hosted Windows preview job.
param([string]$Artifacts, [switch]$Lifecycle)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath "$PSScriptRoot/../.."
$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'target' }
$script = Get-Content -LiteralPath (Join-Path $target 'release/nsis/x64/installer.nsi') -Raw
$hook = Get-Content -LiteralPath 'apps/desktop/src-tauri/windows/open-with.nsh' -Raw
if ($script -notmatch 'open-with\.nsh' -or $script -match '(?im)^\s*!insertmacro APP_(UN)?ASSOCIATE\s') {
  throw 'The preview must not replace the default for any extension.'
}
if ($script -notmatch '!define INSTALLMODE "currentUser"' -or
    $script -notmatch '!define BUNDLEID "app.dotmorn.one"' -or
    $script -notmatch '!define PRODUCTNAME "DotMorn One"') {
  throw 'Unexpected NSIS app ID or install scope'
}
if ($script -match '(?im)^\s*DeleteRegValue\s+\S+\s+"[^"]*\\CurrentVersion\\Run"' -or
    $script -notmatch '(?m)^\s*\$\{If\} \$UpdateMode <> 1\s+!insertmacro DotMornWithdrawLogin\s+\$\{EndIf\}') {
  throw 'Missing path-aware login cleanup or update guard'
}
foreach ($required in @('!insertmacro DotMornWithdrawRun HKCU','!insertmacro DotMornWithdrawRun HKLM',
    'ReadRegStr $R0 ${ROOT}','S== " --dotmorn-one-login"','S== " --dottask-login"', 'StrCpy $R2 $R0 $R1')) {
  if (!$hook.Contains($required)) { throw "Missing login guard $required" }
}
$types=@('md','canvas','base')
foreach ($ext in $types) {
  if (!$hook.Contains('!insertmacro DotMornOffer "'+$ext+'"') -or
      !$hook.Contains('!insertmacro DotMornWithdraw "'+$ext+'"')) {
    throw "Missing open-with lifecycle for .$ext"
  }
}
foreach ($ext in $types) {
  if (!$script.Contains("file-types\$ext.ico")) { throw "Missing icon for .$ext" }
}
if (!$hook.Contains('Software\RegisteredApplications') -or !$hook.Contains('FileAssociations') -or
    $hook -match '(?i)UserChoice' -or !$hook.Contains('DotMornCheckOwner')) {
  throw 'Association capability or ownership guard missing'
}
$activator='{B7318791-B69C-4B57-80F7-3883E38CB5A6}'
foreach ($required in @($activator,'!insertmacro DotMornRegisterNotifications','!insertmacro DotMornWithdrawNotifications',
    'ReadRegStr $R0 HKCU "${DOTMORN_NOTIFY_SERVER}" ""','"CustomActivator" "${DOTMORN_NOTIFY_ID}"',
    '$R0 == ''$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --dotmorn-notification-server''',
    'DeleteRegKey /ifempty HKCU "${DOTMORN_NOTIFY_SERVER}"')) {
  if (!$hook.Contains($required)) { throw "Missing notification guard $required" }
}
Write-Host 'PASS NSIS per-user identity, non-default Open With, notification and login ownership guards'
if (!$Lifecycle) { return }
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:DOTMORN_JOB_HOST -ne 'github-hosted' -or
    $env:RUNNER_OS -ne 'Windows' -or !$env:RUNNER_TEMP -or !$IsWindows) {
  throw 'The installer lifecycle is restricted to a disposable GitHub-hosted Windows runner.'
}
$dest = Join-Path (Resolve-Path -LiteralPath $env:LOCALAPPDATA).Path 'DotMorn One'
$exe=Join-Path $dest 'dotmorn-one.exe'
$remove=Join-Path $dest 'uninstall.exe'
$version=(Get-Content -LiteralPath 'apps/desktop/package.json' -Raw | ConvertFrom-Json).version
$setup=(Get-Item -LiteralPath (Join-Path $Artifacts "DotMorn-One-$version-win-x64-Setup.exe")).FullName
$uninstallKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DotMorn One'
if ((Test-Path -LiteralPath $dest) -or (Test-Path -LiteralPath $uninstallKey)) {
  throw 'Expected a clean preview runner'
}
function Read-DotMornDefault([string]$Extension) {
  $key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Software\Classes\.$Extension")
  if ($null -eq $key) { return $null }
  try {return $key.GetValue('')} finally {$key.Dispose()}
}
$defaults=@{}
foreach ($ext in $types) { $defaults[$ext]=Read-DotMornDefault $ext }
function Test-DotMornRegistration([bool]$Installed) {
  $appKey='HKCU:\Software\Classes\AppUserModelId\app.dotmorn.one'
  $server="HKCU:\Software\Classes\CLSID\$activator\LocalServer32"
  $registered=(Get-ItemProperty -LiteralPath $appKey -Name CustomActivator -ErrorAction SilentlyContinue).CustomActivator
  if ((Test-Path -LiteralPath $server) -ne $Installed -or ($registered -eq $activator) -ne $Installed) {
    throw 'Unexpected notification activation identity'
  }
  if ($Installed -and ((Get-Item -LiteralPath $server).GetValue('') -ne ('"'+$exe+'" --dotmorn-notification-server'))) {
    throw 'Notification activation does not target this installation'
  }
  $cap='Software\DotMorn One\Capabilities'
  $registered=(Get-ItemPropertyValue -LiteralPath 'HKCU:\Software\RegisteredApplications' -Name 'DotMorn One' -ErrorAction SilentlyContinue)
  if (($registered -eq $cap) -ne $Installed) {throw 'Unexpected registered application'}
  foreach ($ext in $types) {
    if ($Installed) {
      $icon=Join-Path $dest "file-types\$ext.ico"
      $iconKey=Get-Item -LiteralPath "HKCU:\Software\Classes\DotMorn.One.Native.$ext\DefaultIcon"
      if (!(Test-Path -LiteralPath $icon) -or $iconKey.GetValue('') -ne ('"'+$icon+'",0')) {throw "Invalid icon .$ext"}
      $handlers=Get-Item -LiteralPath "HKCU:\$cap\FileAssociations"
      if ($handlers.GetValue(".$ext") -ne "DotMorn.One.Native.$ext") {throw "Invalid capability .$ext"}
    }
    if ((Read-DotMornDefault $ext) -cne $defaults[$ext]) {throw "Default for .$ext changed"}
    $id="DotMorn.One.Native.$ext"
    $key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Software\Classes\.$ext\OpenWithProgids")
    $present=$false
    if ($null -ne $key) {
      try { $present=$key.GetValueNames() -contains $id } finally { $key.Dispose() }
    }
    if ($present -ne $Installed) {throw "Incorrect Open With state for .$ext"}
    $cmd="HKCU:\Software\Classes\$id\shell\open\command"
    if ((Test-Path -LiteralPath $cmd) -ne $Installed) {throw "Incorrect registration for .$ext"}
    if ($Installed -and ((Get-Item -LiteralPath $cmd).GetValue('') -ne ('"'+$exe+'" "%1"'))) {
      throw "Unexpected handler for .$ext"
    }
  }
}
Test-DotMornRegistration $false
foreach ($mode in @('/S /NS','/S /NS /UPDATE')) {
  $run=Start-Process -FilePath $setup -ArgumentList $mode -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode -or !(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath $remove) -or
      !(Test-Path -LiteralPath $uninstallKey)) {throw 'Preview installation failed'}
  Test-DotMornRegistration $true
  node apps/desktop/scripts/native-smoke.mjs $exe
  if ($LASTEXITCODE) {throw 'Installed binary failed'}
}
$run=Start-Process -FilePath $remove -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
if ($run.ExitCode -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $uninstallKey)) {
  throw 'Preview uninstall failed'
}
Test-DotMornRegistration $false
Write-Host 'PASS installation, launch, same-version repair, uninstall and original associations'

# Exercise the exact 0.14.0 NSIS handoff only on this release's clean hosted runner.
if ($env:GITHUB_REF -eq 'refs/tags/v0.14.1' -and $version -eq '0.14.1') {
  $oldSetup = Join-Path $env:RUNNER_TEMP 'DotMorn-One-0.14.0-win-x64-Setup.exe'
  Invoke-WebRequest -Uri 'https://github.com/flyingpig0812/DotMorn-One/releases/download/v0.14.0/DotMorn-One-0.14.0-win-x64-Setup.exe' -OutFile $oldSetup -MaximumRetryCount 3
  if ((Get-FileHash -LiteralPath $oldSetup).Hash -ne '1b483e50fa268dfb2a92e48bd074c0fb46db3325d803055a92939d2e0a9ea6ff') {throw 'Unexpected 0.14.0 installer'}
  $run=Start-Process -FilePath $oldSetup -ArgumentList '/S /NS' -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode -or (Get-ItemProperty -LiteralPath $uninstallKey).DisplayVersion -ne '0.14.0') {throw 'Failed to stage 0.14.0'}
  $before=(Get-FileHash -LiteralPath $exe).Hash
  $run=Start-Process -FilePath $setup -ArgumentList "/S /UPDATE /D=$dest" -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode -or (Get-ItemProperty -LiteralPath $uninstallKey).DisplayVersion -ne $version -or
      (Get-FileHash -LiteralPath $exe).Hash -eq $before) {throw 'Setup upgrade failed'}
  Test-DotMornRegistration $true
  node apps/desktop/scripts/native-smoke.mjs $exe
  if ($LASTEXITCODE) {throw 'Upgraded app failed'}
  $run=Start-Process -FilePath $remove -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode -or (Test-Path -LiteralPath $exe)) {throw 'Upgraded installation cleanup failed'}
  Test-DotMornRegistration $false
  Write-Host 'PASS Windows setup 0.14.0 -> 0.14.1'
}
