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
    'Cargo.toml',
    'Cargo.lock',
    'crates',
    'tests/fixtures',
    'apps/mcp-server',
    'apps/desktop/src-tauri',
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
  $paths = git -C $root -c core.quotepath=false ls-files --cached --others --exclude-standard -- @include
  if ($LASTEXITCODE -ne 0) { throw '无法读取 Git 文件清单' }
  # Use the Git allowlist directly. Never enumerate generated Gradle, SPM or Xcode trees.
  $files = @(foreach ($relative in $paths) {
    if ($relative -match '(^|/)(target|dist-tauri|dist-mobile|__pycache__|\.verify|\.tauri)(/|$)|^apps/desktop/src-tauri/gen/|\.pyc$') { throw "排除 $relative" }
    $file = Get-Item -LiteralPath (Join-Path $root $relative) -Force
    if ($file.PSIsContainer) { throw "未预期的目录 $relative" }
    for ($parent = $file.Directory; $parent.FullName.Length -gt $root.Length; $parent = $parent.Parent) {
      if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "不可归档链接目录 $relative" }
    }
    $file
  })
  foreach ($required in @(
    'Cargo.lock','Cargo.toml','apps/desktop/src-tauri/build.rs','apps/desktop/src-tauri/src/lib.rs',
    'apps/mcp-server/src/main.rs','crates/dotmorn-core/src/lib.rs',
    'crates/tauri-plugin-vault-access/ios/Sources/VaultAccessPlugin.swift',
    'crates/tauri-plugin-vault-access/android/src/main/java/app/dotmorn/access/VaultAccessPlugin.kt',
    'apps/desktop/src-tauri/linux/app.dotmorn.one.preview.xml',
    'apps/desktop/src-tauri/tauri.windows.conf.json','apps/desktop/src-tauri/windows/open-with.nsh',
    'apps/desktop/src-tauri/windows/installer.nsi','apps/desktop/src-tauri/windows/LICENSE-tauri.txt',
    'apps/desktop/src-tauri/src/login.rs','apps/desktop/src-tauri/tauri.linux.conf.json',
    'apps/desktop/scripts/native-memory.mjs','apps/desktop/scripts/compare-windows.mjs',
    'tools/linux/build-jammy.sh','tools/linux/check-abi.py','tools/windows/check-setup.ps1',
    'apps/desktop/scripts/native-large.mjs','apps/desktop/scripts/native-tree.mjs',
    'apps/desktop/scripts/native-isolation.mjs','apps/desktop/scripts/native-rendering.mjs',
    'apps/desktop/scripts/windows-shortcut.ps1','apps/desktop/scripts/native-dpi.mjs','apps/desktop/scripts/native-exchange.mjs',
    'tools/linux/desktop.py','tools/linux/metrics.py','tools/linux/large.py','tools/linux/workbench.py','tools/linux/exchange.py',
    'tools/linux/profile_clients.py','tools/linux/continuity.py','tools/linux/updates.py','tools/linux/collect.py','tools/linux/prepare-runtime.sh',
    'apps/desktop/scripts/native-upgrade.mjs','apps/desktop/scripts/native-portable.mjs',
    'apps/desktop/scripts/vscode-mcp-probe.mjs','docs/migration/performance-samples.json',
    'apps/desktop/scripts/codex-mcp-probe.mjs','tools/linux/xdg.py','tools/linux/notifications.py',
    'docs/migration/acceptance.md','docs/migration/performance.md',
    'tests/fixtures/portable.json','tools/verify-windows.mjs'
  )) {
    if ($required -cnotin $paths) { throw "源码包缺少 $required" }
  }
} else {
  $files = @(Get-ChildItem -LiteralPath $root -File -Force -Recurse)
}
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
