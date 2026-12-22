@echo off
rem Restarts the Windows service "GoldTrading" (the Gold app on port 3000).
rem Double-click it: it asks for Administrator rights by itself (UAC prompt).

setlocal
set "SVC=GoldTrading"
set "LOGDIR=C:\ProgramData\GoldTradingService\logs"

rem --- elevate: re-run this file as Administrator if we are not already ---
net session >nul 2>&1
if errorlevel 1 (
  echo Asking for Administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo Restarting service %SVC% ...
powershell -NoProfile -Command "try { Restart-Service -Name '%SVC%' -Force -ErrorAction Stop; Start-Sleep -Seconds 3; Get-Service '%SVC%' | Format-Table -AutoSize Name, Status } catch { Write-Host ('FAILED: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }"
if errorlevel 1 goto :end

rem --- show the newest log lines so you can see the email alerts line ---
if exist "%LOGDIR%" (
  echo.
  echo Last log lines from %LOGDIR%:
  powershell -NoProfile -Command "Start-Sleep -Seconds 2; $f = Get-ChildItem '%LOGDIR%' -Filter *.out.log | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($f) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Content $f.FullName -Tail 8 -Encoding UTF8 }"
)

echo.
echo Open http://localhost:3000/

:end
echo.
pause
