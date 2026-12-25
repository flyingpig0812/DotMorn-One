param([Parameter(Mandatory)][string]$AppFolder,[Parameter(Mandatory)][string]$Portable)
$ErrorActionPreference='Stop'
$root=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("DotMorn-One-pkg-"+[guid]::NewGuid()))
$version=(Get-Content -LiteralPath (Join-Path $AppFolder 'resources/app/package.json') -Raw -Encoding UTF8|ConvertFrom-Json).version
$program=New-Item -ItemType Directory -Path (Join-Path $root 'old program')
$exe=Join-Path $program 'DotMorn One.exe'
Set-Content -LiteralPath $exe -Value 'old'
Set-Content -LiteralPath (Join-Path $program 'personal.md') -Value 'keep'
$zip=Join-Path $root 'candidate.zip'
[IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path $AppFolder).Path,$zip)
foreach($kind in 'portable','zip'){
  $dir=New-Item -ItemType Directory -Path (Join-Path $root ([guid]::NewGuid().ToString()))
  $package=if($kind -eq 'portable'){(Resolve-Path $Portable).Path}else{$zip}
  $digest=(Get-FileHash -LiteralPath $package).Hash
  $job=@{kind=$kind;restart=$false;version=$version;program=$exe;package=$package;sha256=$digest}
  $job|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $dir 'job.json') -Encoding utf8
  $script=Join-Path $dir 'update.ps1'
  Copy-Item -LiteralPath "$PSScriptRoot/update.ps1" -Destination $script
  Set-Content -LiteralPath (Join-Path $dir 'confirmed') -Value 'ok'
  Set-Content -LiteralPath (Join-Path $dir 'qa') -Value '1'
  $proc=Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WorkingDirectory $dir -ArgumentList '-NoProfile -NonInteractive -File .\update.ps1 -ParentId 2147483646' -WindowStyle Hidden -Wait -PassThru
  if ($proc.ExitCode){throw (Get-Content (Join-Path $dir 'result.txt') -Raw)}
  if ($kind -eq 'portable'){
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $digest -or (Get-Content -LiteralPath "$exe.$($dir.Name).previous") -ne 'old'){throw 'portable verification failed'}
  }else{
    $next=Join-Path $root "DotMorn-One-$version-$($dir.Name)"
    if ((Get-FileHash (Join-Path $next 'DotMorn One.exe')).Hash -ne (Get-FileHash (Join-Path $AppFolder 'DotMorn One.exe')).Hash){throw 'zip verification failed'}
  }
  if ((Get-Content -LiteralPath (Join-Path $program 'personal.md')) -ne 'keep'){throw 'personal document lost'}
  Write-Output "$kind verified"
}
$resolved=(Resolve-Path -LiteralPath $root).Path
if ([IO.Path]::GetDirectoryName($resolved) -eq (Resolve-Path ([IO.Path]::GetTempPath())).Path.TrimEnd('\') -and $root.Name -match '^DotMorn-One-pkg-[a-f0-9-]{36}$'){
  Remove-Item -LiteralPath $resolved -Recurse -Force
}
