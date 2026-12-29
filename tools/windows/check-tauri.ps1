param([Parameter(Mandatory)][string]$Artifacts,[string]$ExtractTool='',[switch]$StartupOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath "$PSScriptRoot/../.."
$base=(Resolve-Path -LiteralPath $Artifacts).Path
$version=(Get-Content -LiteralPath apps/desktop/package.json -Raw|ConvertFrom-Json).version
$prefix="DotMorn-One-$version-win-x64"
foreach ($line in Get-Content -LiteralPath "$base/SHA256SUMS.txt") {
  if ($line -notmatch '^([0-9a-f]{64})  ([\w.-]+)$') { throw 'Malformed asset checksum' }
  if ((Get-FileHash -LiteralPath "$base/$($Matches[2])").Hash -ne $Matches[1]) { throw 'Invalid asset checksum' }
}
$folder=Join-Path (Split-Path -Parent $base) ("verify-"+[guid]::NewGuid())
[IO.Compression.ZipFile]::ExtractToDirectory("$base/$prefix.zip",$folder)
$exe=(Get-Item -LiteralPath "$base/$prefix.exe").FullName
$expanded=Join-Path $folder 'DotMorn One.exe'
if ((Get-FileHash -LiteralPath $expanded).Hash -ne (Get-FileHash -LiteralPath $exe).Hash) { throw 'Different application images' }
$installer=Get-Item -LiteralPath "$base/$prefix-Setup.exe"
if (!$ExtractTool) { $ExtractTool=Join-Path $env:ProgramFiles '7-Zip/7z.exe' }
if (!(Test-Path -LiteralPath $ExtractTool)) { throw '7-Zip is needed for the NSIS inspection' }
& $ExtractTool t -bso0 -bsp0 $installer.FullName
if ($LASTEXITCODE) { throw 'NSIS integrity test failed' }
$nsis=Join-Path $folder 'nsis'
& $ExtractTool x -bso0 -bsp0 $installer.FullName "-o$nsis" 'dotmorn-one.exe'
if ($LASTEXITCODE) { throw 'NSIS extraction failed' }
$embedded=Join-Path $nsis 'dotmorn-one.exe'
# Tauri stamps the NSIS payload with its three-byte distribution type.
# Normalize only that single known marker in memory and verify every other byte.
$payload=[IO.File]::ReadAllBytes($embedded)
$ascii=[Text.Encoding]::ASCII.GetString($payload)
$tag='__TAURI_BUNDLE_TYPE_VAR_NSS'
$standalone=[Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($exe))
$unknown='__TAURI_BUNDLE_TYPE_VAR_UNK'
$at=$standalone.IndexOf($unknown,[StringComparison]::Ordinal)
if ($at -lt 0 -or $at -ne $standalone.LastIndexOf($unknown,[StringComparison]::Ordinal) -or $ascii.Substring($at,$tag.Length) -cne $tag) { throw 'NSIS type marker missing or ambiguous' }
[Text.Encoding]::ASCII.GetBytes('__TAURI_BUNDLE_TYPE_VAR_UNK').CopyTo($payload,$at)
$stream=[IO.MemoryStream]::new($payload)
try {
  if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $exe).Hash) { throw 'NSIS payload differs outside the package marker' }
} finally { $stream.Dispose() }
Set-Location apps/desktop
if ($StartupOnly) { $env:DOTMORN_STARTUP_ONLY='1' }
foreach ($app in @($exe,$expanded,$embedded)) {
  node scripts/native-smoke.mjs $app
  if ($LASTEXITCODE) {throw 'Packaged startup failed'}
}
if ($StartupOnly) { Write-Host 'PASS package integrity and startup'; return }
node scripts/native-vault.mjs $expanded
if ($LASTEXITCODE) {throw 'Packaged vault check failed'}
node scripts/native-mcp.mjs $exe
if ($LASTEXITCODE) {throw 'Packaged MCP check failed'}
Set-Location -LiteralPath "$PSScriptRoot/../.."
Write-Host 'PASS Windows packages, NSIS payload, WebView2 startup, notes, MCP'
