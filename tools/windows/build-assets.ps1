param(
  [ValidateSet('portable','zip','installer','all')] [string]$Format = 'all',
  [string]$Tag = ''
)
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/../.."
$version = (Get-Content apps/desktop/package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or ($Tag -and $Tag -cne "v$version")) {
  throw "Unexpected tag $Tag for version $version"
}
$prefix = "DotMorn-One-$version-win-x64"
$out = (New-Item -ItemType Directory -Path "output/assets-$([guid]::NewGuid())" ).FullName
$release = 'apps/desktop/release'
# 仅收集本次生成的目录，排除本机已有版本和 NSIS 中间文件。
$before = @(Get-ChildItem $release -Directory -ErrorAction SilentlyContinue).FullName
$target = if ($Format -in 'zip','installer') { 'package' } else { 'portable' }
# The existing release channel always ships the Electron fallback, even when the default changes.
npm run ("${target}:electron")
if ($LASTEXITCODE) { throw 'Packaging failed' }
$created = Get-ChildItem $release -Directory | Where-Object { $_.FullName -notin $before }
if ($Format -in 'portable','all') {
  $portable = @($created | Where-Object Name -Like "DotMorn-One-$version-*-portable")
  if (!$portable.Count) { $portable = @($created | Where-Object Name -eq "DotMorn-One-$version-portable") }
  if ($portable.Count -ne 1) { throw 'Expected one portable directory' }
  $exe = Get-Item "$($portable[0].FullName)/DotMorn One.exe"
  if ($exe.VersionInfo.ProductVersion -ne $version -or $exe.Length -lt 1MB) { throw 'Invalid portable executable' }
  Copy-Item $exe.FullName "$out/$prefix.exe"
}
if ($Format -ne 'portable') {
  $app = @($created | Where-Object { $_.Name -like "$prefix-*" -and (Test-Path "$($_.FullName)/resources/app/package.json") })
  if ($app.Count -ne 1) { throw 'Expected one application directory' }
  if ($Format -in 'installer','all') {
    $stage = "$out-installer"
    Push-Location apps/desktop
    try {
      node scripts/windows/installer.mjs $app[0].FullName $stage
      if ($LASTEXITCODE) { throw 'Installer build failed' }
    } finally { Pop-Location }
    $setup = Get-Item "$stage/$prefix-Setup.exe"
    if ($setup.VersionInfo.ProductVersion -ne $version -or $setup.Length -lt 1MB) { throw 'Invalid setup' }
    Push-Location apps/desktop
    try {
      node scripts/windows/check-setup.mjs $setup.FullName $app[0].FullName (Get-FileHash $setup.FullName).Hash
      if ($LASTEXITCODE) { throw 'Setup smoke test failed' }
      node scripts/update-upgrade-smoke.mjs $app[0].FullName $setup.FullName
      if ($LASTEXITCODE) { throw 'Signed update smoke test failed' }
    } finally { Pop-Location }
    Copy-Item $setup.FullName $out
  }
}
if ($Format -in 'all','zip') {
  [IO.Compression.ZipFile]::CreateFromDirectory($app[0].FullName, "$out/$prefix.zip")
  $zip = [IO.Compression.ZipFile]::OpenRead("$out/$prefix.zip")
  try {
    foreach ($entry in 'DotMorn One.exe','resources/app/dist/desktop/main.cjs','resources/app/dist/index.html','THIRD-PARTY-NOTICES.txt') {
      if (!$zip.GetEntry($entry).Length) { throw "Missing $entry" }
    }
  } finally { $zip.Dispose() }
}
Copy-Item THIRD_PARTY_NOTICES.md,docs/licenses/THIRD-PARTY-NOTICES.txt $out
Get-ChildItem $out -File | Get-FileHash -Algorithm SHA256 | ForEach-Object {
  "$($_.Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($_.Path))"
} | Set-Content "$out/SHA256SUMS.txt" -Encoding ascii
if ($env:GITHUB_OUTPUT) { "path=$out" >> $env:GITHUB_OUTPUT }
Write-Host "Assets: $out"
