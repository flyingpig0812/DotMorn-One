# 可重复的候选归档。始终写到新文件，禁止把整个工作区放入源码包。
param(
 [Parameter(Mandatory)][ValidateSet('source','portable')][string]$Kind,
 [Parameter(Mandatory)][string]$Destination,
 [string]$Program
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$version = (Get-Content -LiteralPath (Join-Path $root 'apps/desktop/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$stem = "DotMorn-One-$version"
if ($Kind -eq 'source') {
  $name = "$stem-source"
  $include = @(
    '.github',
    '.gitignore',
    'LICENSE',
    'README.md',
    'README_EN.md',
    'package.json',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'THIRD_PARTY_NOTICES.md',
    'docs',
    'tools',
    'packages/core/src',
    'packages/core/package.json',
    'apps/desktop/src',
    'apps/desktop/public',
    'apps/desktop/scripts',
    'apps/desktop/tests',
    'apps/desktop/package.json',
    'apps/desktop/package-lock.json',
    'apps/desktop/tsconfig.json',
    'apps/desktop/vite.config.ts',
    'apps/desktop/index.html'
  )
} else {
  $root = (Resolve-Path -LiteralPath $Program).Path
  $name = "$stem-win-x64"
  foreach ($need in @('DotMorn One.exe','RELEASE.txt','THIRD-PARTY-NOTICES.txt','LICENSE-DotMorn-One.txt','LICENSE','LICENSES.chromium.html','resources/app/dist/desktop/main.cjs')) {
    if (!(Test-Path -LiteralPath (Join-Path $root $need) -PathType Leaf)) { throw "归档缺少 $need" }
  }
  $manifest = Get-Content -LiteralPath (Join-Path $root 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($manifest.version -ne $version -or $manifest.productName -ne 'DotMorn One') { throw '版本不一致' }
  $include = @('.')
}
$dir = [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($Destination))
$archive = Join-Path $dir.FullName "$name.zip"
$base = $root.TrimEnd('\') + '\'
# Respect the repository ignore rules, including local QA material.
if ($Kind -eq 'source') {
  if (!(Test-Path -LiteralPath (Join-Path $root '.git'))) { throw '请在 Git 工作区中生成源码包' }
  $allowed = @{}
  $paths = git -C $root -c core.quotepath=false ls-files --cached --others --exclude-standard -- @include
  if ($LASTEXITCODE -ne 0) { throw '无法读取 Git 文件清单' }
  foreach ($p in $paths) { $allowed[$p] = $true }
}
$files = @(foreach ($item in $include) {
  $source = Get-Item -LiteralPath (Join-Path $root $item) -Force
  $entries = if ($source.PSIsContainer) { Get-ChildItem -LiteralPath $source.FullName -File -Force -Recurse } else { $source }
  foreach ($entry in $entries) {
    if ($Kind -ne 'source' -or $allowed.ContainsKey($entry.FullName.Substring($base.Length).Replace('\','/'))) { $entry }
  }
})
$zip = [IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
try {
 foreach ($f in $files | Sort-Object FullName) {
   if (!$f.FullName.StartsWith($base,[StringComparison]::OrdinalIgnoreCase) -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '路径不在候选目录或是链接' }
   $relative = $f.FullName.Substring($base.Length).Replace('\','/')
   if ($Kind -eq 'source' -and $relative -match '(^|/)(node_modules|release|dist|output|coverage|\.git|\.env(\.[^/]*)?|\.npmrc|\.obsidian|\.mynode|\.dotmorn-one|\.dottask|\.gradle|Pods|DerivedData)(/|$)|\.(log|pem|pfx|key|kdbx|keystore|jks|mobileprovision|p12|exe|msi|apk|ipa)$') { throw "排除 $relative" }
   [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$f.FullName,"$name/$relative",[IO.Compression.CompressionLevel]::Optimal)
 }
} finally { $zip.Dispose() }
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
 if ($zip.Entries.Count -ne $files.Count) { throw '归档数目不一致' }
 foreach ($item in $zip.Entries) {
  $src = Join-Path $root $item.FullName.Substring($name.Length+1)
  $inputStream = $item.Open()
  try { $actual = (Get-FileHash -Algorithm SHA256 -InputStream $inputStream).Hash } finally { $inputStream.Dispose() }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash -ne $actual) { throw "归档内容不一致 $src" }
 }
} finally { $zip.Dispose() }
Write-Output "$archive · $($files.Count) 个文件内容核对通过"
