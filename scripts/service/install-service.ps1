# Installs (or reinstalls) the Gold app as the Windows service "GoldTrading".
# Run from an elevated PowerShell:  powershell -ExecutionPolicy Bypass -File D:\Gold\scripts\service\install-service.ps1
# Uses the same WinSW wrapper as the GHPWeb service (copied, GHPWeb is not touched).
#
# Day-to-day:  Restart-Service GoldTrading   |   Stop-Service / Start-Service GoldTrading
# Logs:        C:\ProgramData\GoldTradingService\logs\
# Uninstall:   C:\ProgramData\GoldTradingService\GoldTrading.exe uninstall

$ErrorActionPreference = 'Stop'
$id      = 'GoldTrading'
$dir     = "C:\ProgramData\${id}Service"
$winsw   = 'C:\ProgramData\GHPWebService\GHPWebService.exe'
$xmlSrc  = Join-Path $PSScriptRoot "$id.xml"
$logFile = Join-Path $env:TEMP 'gold-service-install.log'
Start-Transcript -Path $logFile -Force | Out-Null

try {
  if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'ต้องรันแบบ Administrator'
  }
  if (-not (Test-Path $winsw)) { throw "ไม่พบ WinSW ที่ $winsw" }

  New-Item -ItemType Directory -Force "$dir\logs" | Out-Null
  $exe = Join-Path $dir "$id.exe"

  # Reinstall cleanly if it already exists.
  if (Get-Service $id -ErrorAction SilentlyContinue) {
    & $exe stop 2>$null | Out-Null
    & $exe uninstall
    Start-Sleep 2
  }

  Copy-Item $winsw $exe -Force
  Copy-Item $xmlSrc (Join-Path $dir "$id.xml") -Force

  # NetworkService must read D:\Gold (code, .env) and write the run logs/cache.
  icacls 'D:\Gold' /grant 'NT AUTHORITY\NetworkService:(OI)(CI)M' /T /Q | Out-Null
  icacls $dir /grant 'NT AUTHORITY\NetworkService:(OI)(CI)M' /T /Q | Out-Null

  # Free port 3000 if a hand-started `node server.js` from D:\Gold holds it.
  $c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
  if ($c) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
    if ($p.CommandLine -match 'server\.js' -and $p.ExecutablePath -match 'node') {
      Write-Host "หยุด node เดิมที่ถือพอร์ต 3000 (PID $($p.ProcessId))"
      Stop-Process -Id $p.ProcessId -Force
      Start-Sleep 1
    } else {
      throw "พอร์ต 3000 ถูกโปรแกรมอื่นใช้อยู่: $($p.CommandLine)"
    }
  }

  & $exe install
  # Run as NetworkService like GHPWeb; start a little after boot.
  sc.exe config $id obj= 'NT AUTHORITY\NetworkService' start= delayed-auto | Out-Null
  & $exe start
  Start-Sleep 4
  Get-Service $id | Format-Table Name, Status, StartType -AutoSize
  Write-Host 'เสร็จ — เปิด http://localhost:3000/'
} catch {
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
} finally {
  Stop-Transcript | Out-Null
}
