# Native Windows packages are intentionally separate from the Electron channel.
param([string]$Tag='', [switch]$CollectOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath "$PSScriptRoot/../.."
if (![Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Windows x64 is required' }
$app=Get-Content -LiteralPath 'apps/desktop/package.json' -Raw | ConvertFrom-Json
$config=Get-Content -LiteralPath 'apps/desktop/src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
$v=$config.version
if ($app.version -ne $v -or ($Tag -and $Tag -cne "v$v") -or
    $v -notmatch '^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$' -or
    !(Select-String -LiteralPath 'Cargo.toml' -SimpleMatch -Pattern ('version = "'+$v+'"'))) {
  throw 'App, Tauri, workspace and tag versions must agree'
}
if ($Tag -and !$env:DOTMORN_UPDATE_PUBLIC_KEY) { throw 'A tagged build requires the native update verification key' }
$began=[DateTime]::UtcNow
if (!$CollectOnly) {
  npm --prefix apps/desktop run tauri -- build --bundles nsis
  if ($LASTEXITCODE) { throw 'Native build failed' }
}
$prefix="DotMorn-One-Tauri-$v-win-x64"
$target=if ($env:CARGO_TARGET_DIR) { Join-Path $env:CARGO_TARGET_DIR 'release' } else { 'target/release' }
$exe=Get-Item -LiteralPath "$target/dotmorn-one.exe"
$mcp=Get-Item -LiteralPath "$target/dotmorn-mcp.exe"
$setup=Get-Item -LiteralPath "$target/bundle/nsis/$($config.productName)_$($v)_x64-setup.exe"
if (!$CollectOnly -and $setup.LastWriteTimeUtc -lt $began.AddSeconds(-2)) { throw 'Stale NSIS installer' }
if ($exe.Length -lt 1MB -or $mcp.Length -lt 1MB -or $setup.Length -lt 1MB) { throw 'Incomplete Windows build' }
$run=(New-Item -ItemType Directory -Path "output/windows-$([guid]::NewGuid())").FullName
$out=(New-Item -ItemType Directory -Path "$run/assets").FullName
$expanded=(New-Item -ItemType Directory -Path "$run/expanded").FullName
Copy-Item -LiteralPath $exe.FullName -Destination "$out/$prefix.exe"
Copy-Item -LiteralPath $setup.FullName -Destination "$out/$prefix-Setup.exe"
Copy-Item -LiteralPath $exe.FullName -Destination "$expanded/DotMorn One.exe"
Copy-Item -LiteralPath 'LICENSE' -Destination $expanded
$notices=Get-Content -LiteralPath 'docs/licenses/THIRD-PARTY-NOTICES.txt' -Raw -Encoding UTF8
if (Test-Path -LiteralPath 'apps/desktop/build/native-notices.txt') {
  $notices+=[Environment]::NewLine+(Get-Content -LiteralPath 'apps/desktop/build/native-notices.txt' -Raw -Encoding UTF8)
}
[IO.File]::WriteAllText("$expanded/THIRD-PARTY-NOTICES.txt",$notices,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$expanded/RELEASE.txt",("DotMorn One Tauri "+$v+[char]10+"Windows x64, WebView2"+[char]10),[Text.UTF8Encoding]::new($false))
[IO.Compression.ZipFile]::CreateFromDirectory($expanded,"$out/$prefix.zip")
$archive=[IO.Compression.ZipFile]::OpenRead("$out/$prefix.zip")
try {
  foreach ($entry in 'DotMorn One.exe','THIRD-PARTY-NOTICES.txt','LICENSE','RELEASE.txt') {
    if (!$archive.GetEntry($entry).Length) { throw "Missing $entry" }
  }
  if ($archive.GetEntry('DotMorn One.exe').Length -ne $exe.Length) { throw 'Truncated application image' }
} finally { $archive.Dispose() }
Copy-Item -LiteralPath "$expanded/THIRD-PARTY-NOTICES.txt" -Destination $out
Get-ChildItem -LiteralPath $out -File | Sort-Object Name | Get-FileHash -Algorithm SHA256 | ForEach-Object {
  "$($_.Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($_.Path))"
} | Set-Content -LiteralPath "$out/SHA256SUMS.txt" -Encoding ascii
if ($env:GITHUB_OUTPUT) { Add-Content -LiteralPath $env:GITHUB_OUTPUT -Value "path=$out" }
Write-Host "Assets $out"
Get-ChildItem -LiteralPath $out -File | Select-Object Name,Length
