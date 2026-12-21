@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title Dataset Factory - Stop

set "PORT=5731"

rem ---- Locate the listener on PORT and check that it is this Dataset Factory service ----
set "TARGET="
for /f "usebackq tokens=1" %%P in (`powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $c.OwningProcess) -ErrorAction SilentlyContinue; if ($p -and $p.CommandLine -match 'cli[\\/]dist[\\/]index\.js' -and $p.CommandLine -match 'serve') { Write-Output $p.ProcessId } else { Write-Output 'FOREIGN' } }" 2^>nul`) do set "TARGET=%%P"

if not defined TARGET goto :not_running
if "%TARGET%"=="FOREIGN" goto :foreign

echo 正在停止 Dataset Factory 服务（PID=%TARGET%，端口 %PORT%）...
taskkill /PID %TARGET% /T /F >nul 2>nul
if errorlevel 1 goto :kill_failed

set /a WAIT_TRIES=20
:wait_free
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }" >nul 2>nul
if not errorlevel 1 goto :stopped
set /a WAIT_TRIES-=1
if %WAIT_TRIES% leq 0 goto :still_listening
ping -n 2 127.0.0.1 >nul
goto :wait_free

:stopped
echo 服务已停止。
ping -n 3 127.0.0.1 >nul
exit /b 0

:not_running
echo 未找到运行中的 Dataset Factory 服务（端口 %PORT% 无监听进程）。
ping -n 3 127.0.0.1 >nul
exit /b 0

:still_listening
echo [警告] 已尝试结束 PID %TARGET%，但端口 %PORT% 仍在监听，请检查是否还有其他实例。
pause
exit /b 1

:foreign
echo 端口 %PORT% 的监听进程不是 Dataset Factory 服务，已拒绝结束。
echo 请确认占用该端口的程序来源后再手动处理。
pause
exit /b 1

:kill_failed
echo [错误] 停止失败：可能权限不足或进程已退出，请稍后重试。
pause
exit /b 1