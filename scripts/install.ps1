# 标卡插件安装脚本：备份运行版 -> 复制 -> MD5 校验 -> 提示重启
# 用法: pwsh -File scripts\install.ps1 [-Profile desktop]
param([string]$ProfileName = 'desktop')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$lib = Join-Path $root 'lib'
$dest = Join-Path $env:USERPROFILE ".dsh\profiles\$ProfileName\node_modules\dsh-biaoka\lib"
if (-not (Test-Path -LiteralPath $dest)) { throw "运行目录不存在: $dest（先通过 DSH 安装插件）" }
$pkg = Split-Path -Parent $dest
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($f in 'client.js', 'index.js') {
  $target = Join-Path $dest $f
  if (Test-Path -LiteralPath $target) { Copy-Item -LiteralPath $target -Destination "$target.bak-$stamp" -Force }
  Copy-Item -LiteralPath (Join-Path $lib $f) -Destination $target -Force
  $a = (Get-FileHash -LiteralPath (Join-Path $lib $f) -Algorithm MD5).Hash
  $b = (Get-FileHash -LiteralPath $target -Algorithm MD5).Hash
  if ($a -ne $b) { throw "MD5 不一致: $f（安装失败，回滚: scripts\rollback.ps1）" }
  Write-Output "OK $f  $a"
}
# 运行版包元数据也要跟着版本走，否则插件市场仍显示旧版本
foreach ($f in 'package.json', 'README.md', 'LICENSE', 'cordis.patch.yml') {
  $source = Join-Path $root $f
  $target = Join-Path $pkg $f
  if (Test-Path -LiteralPath $target) { Copy-Item -LiteralPath $target -Destination "$target.bak-$stamp" -Force }
  Copy-Item -LiteralPath $source -Destination $target -Force
  $a = (Get-FileHash -LiteralPath $source -Algorithm MD5).Hash
  $b = (Get-FileHash -LiteralPath $target -Algorithm MD5).Hash
  if ($a -ne $b) { throw "MD5 不一致: $f（安装失败，回滚: scripts\rollback.ps1）" }
  Write-Output "OK $f  $a"
}
$docsSource = Join-Path $root 'docs'
if (Test-Path -LiteralPath $docsSource) {
  $docsTarget = Join-Path $pkg 'docs'
  if (Test-Path -LiteralPath $docsTarget) { Copy-Item -LiteralPath $docsTarget -Destination "$docsTarget.bak-$stamp" -Recurse -Force }
  Copy-Item -LiteralPath $docsSource -Destination $pkg -Recurse -Force
  Write-Output "OK docs\  (recursive)"
}
Write-Output "备份后缀: .bak-$stamp"
Write-Output '安装完成。重启 DSH 后生效（宿主进程缓存插件代码，整页刷新不够）。'