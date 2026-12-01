# 标卡插件回滚脚本：把运行版恢复到最近一次 install 备份
# 用法: pwsh -File scripts\rollback.ps1 [-Profile desktop] [-Stamp yyyyMMdd-HHmmss]
param([string]$ProfileName = 'desktop', [string]$Stamp = '')
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:USERPROFILE ".dsh\profiles\$ProfileName\node_modules\dsh-biaoka\lib"
foreach ($f in 'client.js', 'index.js') {
  $backups = Get-ChildItem -LiteralPath $dest -Filter "$f.bak-*" | Sort-Object Name -Descending
  if ($Stamp) { $backups = $backups | Where-Object { $_.Name -eq "$f.bak-$Stamp" } }
  $pick = $backups | Select-Object -First 1
  if (-not $pick) { throw "找不到备份: $f.bak-*" }
  Copy-Item -LiteralPath $pick.FullName -Destination (Join-Path $dest $f) -Force
  $a = (Get-FileHash -LiteralPath $pick.FullName -Algorithm MD5).Hash
  $b = (Get-FileHash -LiteralPath (Join-Path $dest $f) -Algorithm MD5).Hash
  if ($a -ne $b) { throw "回滚校验失败: $f" }
  Write-Output "已回滚 $f <- $($pick.Name)"
}
Write-Output '回滚完成。重启 DSH 后生效。'