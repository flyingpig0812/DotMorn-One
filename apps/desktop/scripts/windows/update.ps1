param([Parameter(Mandatory)][int]$ParentId)
$ErrorActionPreference='Stop'
$job=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'job.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$target=$job.program
$dir=Split-Path -Parent $target
$package=$job.package
$token=Split-Path -Leaf $PSScriptRoot
$old="$target.$token.previous"
$log=Join-Path $PSScriptRoot 'result.txt'
function Get-DotTaskDigest([string]$File){
  $stream=[IO.File]::OpenRead($File)
  $hash=[Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-','') }
  finally { $stream.Dispose(); $hash.Dispose() }
}
function Start-DotTask([string]$File){
  Remove-Item Env:DOTTASK_PORTABLE_EXE -ErrorAction SilentlyContinue
  Start-Process -FilePath $File -WorkingDirectory (Split-Path -Parent $File) -WindowStyle Normal
}
try {
  $parent=Get-Process -Id $ParentId -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'ready'),'ready')
  if($parent -and !$parent.WaitForExit(90000)){exit 1}
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'exited'),'ok')
  if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'confirmed'))){exit 1}
  if ((Get-DotTaskDigest $package) -ne $job.sha256){throw 'Invalid package'}
  if ($job.kind -eq 'setup'){
    if (!(Test-Path -LiteralPath (Join-Path $dir '.dottask-install'))){throw 'Missing installation marker'}
    $process=Start-Process -FilePath $package -ArgumentList "/S /D=$dir" -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -or (Get-Content -LiteralPath (Join-Path $dir '.dottask-install') -Raw).Trim() -ne "DotTask $($job.version)"){throw 'Setup failed'}
  } elseif ($job.kind -eq 'portable'){
    $next="$target.$token.pending"
    [IO.File]::Copy($package,$next,$false)
    if ((Get-DotTaskDigest $next) -ne $job.sha256){throw 'Invalid copy'}
    for($i=0;$i -lt 40;$i++){
      try{[IO.File]::Replace($next,$target,$old);break}
      catch{if($i -eq 39){throw};Start-Sleep -Milliseconds 250}
    }
  } elseif ($job.kind -eq 'zip'){
    $next=Join-Path (Split-Path -Parent $dir) "DotTask-$($job.version)-$token"
    if(Test-Path -LiteralPath $next){throw 'Existing folder'}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($package,$next)
    $info=Get-Content -LiteralPath (Join-Path $next 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if($info.version -ne $job.version -or $info.productName -ne 'DotTask'){throw 'Unexpected archive'}
    $target=Join-Path $next 'DotTask.exe'
    if(!$job.restart -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'qa'))){Start-Process -FilePath explorer.exe -ArgumentList ('"'+$next+'"') -WindowStyle Normal}
  } else {throw 'Unexpected package type'}
  [IO.File]::WriteAllText($log,"installed $target")
  if($job.restart){
    Start-DotTask $target
    for($i=0;$i -lt 180;$i++){
      if(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'started')){exit 0}
      Start-Sleep -Milliseconds 500
    }
    throw 'Startup not confirmed'
  }
} catch {
  [IO.File]::WriteAllText($log,"failed $($_.Exception.Message)")
  if($job.kind -eq 'portable' -and (Test-Path -LiteralPath $old)){
    [IO.File]::Replace($old,$target,"$target.$token.failed")
    Start-DotTask $target
  } elseif ($job.kind -eq 'zip' -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'qa'))){Start-DotTask $job.program}
  elseif (!(Test-Path -LiteralPath (Join-Path $dir '.dottask-qa')) -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'qa'))) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show("DotTask 更新未完成，请检查原程序和安装目录。诊断文件位于 $log","DotTask")
  }
  exit 1
}
