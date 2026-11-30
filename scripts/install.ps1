# 标卡插件安装脚本：备份运行版 -> 复制 -> MD5 校验 -> 提示重启
# 用法: pwsh -File scripts\install.ps1 [-Profile desktop]
param([string]$ProfileName = 'desktop')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$lib = Join-Path $root 'lib'
$dest = Join-Path $env:USERPROFILE ".dsh\profiles\$ProfileName\node_modules\dsh-biaoka\lib"
if (-not (Test-Path -LiteralPath $dest)) { throw "运行目录不存在: $dest（先通过 DSH 安装插件）" }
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
Write-Output "备份后缀: .bak-$stamp"
Write-Output '安装完成。重启 DSH 后生效（宿主进程缓存插件代码，整页刷新不够）。'