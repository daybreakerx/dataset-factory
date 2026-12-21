@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title Dataset Factory

set "PORT=5731"
set "URL=http://127.0.0.1:%PORT%"

rem Args: --no-open skips opening the browser; --rebuild forces pnpm build.
set "NO_OPEN=0"
set "FORCE_BUILD=0"
call :parse_args %*

rem ---- Check Node.js ----
where node >nul 2>nul
if errorlevel 1 goto :no_node

rem ---- Pick package manager: corepack pnpm first (honors packageManager in package.json) ----
set "PNPM="
where corepack >nul 2>nul && set "PNPM=corepack pnpm"
if not defined PNPM (
  where pnpm >nul 2>nul && set "PNPM=pnpm"
)
if not defined PNPM goto :no_pnpm

rem ---- Inspect existing listener on PORT: our own service or a foreign program ----
set "RUNNING_PID="
for /f "usebackq tokens=1" %%P in (`powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $c.OwningProcess) -ErrorAction SilentlyContinue; if ($p -and $p.CommandLine -match 'cli[\\/]dist[\\/]index\.js' -and $p.CommandLine -match 'serve') { Write-Output $p.ProcessId } else { Write-Output 'FOREIGN' } }" 2^>nul`) do set "RUNNING_PID=%%P"

if "%RUNNING_PID%"=="FOREIGN" goto :port_foreign

rem ---- First run: install dependencies when node_modules is missing ----
if not exist "node_modules" (
  echo [1/2] 首次运行，正在安装依赖（pnpm install）...
  call %PNPM% install --frozen-lockfile
  if errorlevel 1 goto :fail
)

rem ---- Decide whether to rebuild: forced, missing artifacts, or stale artifacts ----
set "NEED_BUILD=%FORCE_BUILD%"
if "%NEED_BUILD%"=="1" goto :build_decided
if not exist "packages\core\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\server\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\cli\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\web\dist\index.html" set "NEED_BUILD=1"
if "%NEED_BUILD%"=="1" goto :build_decided

rem ---- Compare newest source mtime with oldest dist mtime (prints 1 when stale) ----
set "STALE=0"
for /f "usebackq tokens=1" %%R in (`powershell -NoProfile -Command "$dates = @(Get-ChildItem -Path 'packages\core\src','packages\server\src','packages\cli\src','packages\web\src' -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { $_.LastWriteTimeUtc }); foreach ($f in @('packages\core\package.json','packages\server\package.json','packages\cli\package.json','packages\web\package.json','package.json','pnpm-lock.yaml','tsconfig.base.json')) { $i = Get-Item $f -ErrorAction SilentlyContinue; if ($i) { $dates += $i.LastWriteTimeUtc } }; $newest = ($dates | Measure-Object -Maximum).Maximum; $dists = @(); foreach ($d in @('packages\core\dist\index.js','packages\server\dist\index.js','packages\cli\dist\index.js','packages\web\dist\index.html')) { $i = Get-Item $d -ErrorAction SilentlyContinue; if ($i) { $dists += $i.LastWriteTimeUtc } }; $oldest = ($dists | Measure-Object -Minimum).Minimum; if ($newest -and $oldest -and ($newest -gt $oldest)) { Write-Output '1' } else { Write-Output '0' }" 2^>nul`) do set "STALE=%%R"
if "%STALE%"=="1" set "NEED_BUILD=1"

:build_decided
rem ---- Existing service: reuse only when it is healthy and already on the latest build ----
if not defined RUNNING_PID goto :maybe_build
if "%NEED_BUILD%"=="1" goto :restart_running
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -Uri '%URL%/api/health' -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }" >nul 2>nul
if not errorlevel 1 goto :already_running
echo [提示] 检测到服务进程在运行但健康检查未通过，正在重启...
goto :kill_running

:restart_running
echo [提示] 检测到代码已更新，正在停止旧服务并重新构建（PID=%RUNNING_PID%）...

:kill_running
taskkill /PID %RUNNING_PID% /T /F >nul 2>nul
set /a WAIT_TRIES=20
:wait_free
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }" >nul 2>nul
if not errorlevel 1 goto :maybe_build
set /a WAIT_TRIES-=1
if %WAIT_TRIES% leq 0 goto :cannot_stop
ping -n 2 127.0.0.1 >nul
goto :wait_free

:cannot_stop
echo [错误] 无法停止占用端口 %PORT% 的旧服务（PID=%RUNNING_PID%），请手动结束该进程后重试。
pause
exit /b 1

:maybe_build
if "%NEED_BUILD%"=="1" goto :do_build
goto :launch

:do_build
echo [2/2] 检测到源码有更新或缺少构建产物，正在构建项目（pnpm build）...
call %PNPM% build
if errorlevel 1 goto :fail

:launch
echo.
echo 正在启动 Dataset Factory...
echo 访问地址：%URL%
echo 按 Ctrl+C 或关闭此窗口可停止服务，也可以运行 stop.bat 停止。
echo.

rem ---- Open the browser in background once the service is healthy ----
if "%NO_OPEN%"=="0" (
  start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{Invoke-WebRequest -UseBasicParsing -Uri '%URL%/api/health' -TimeoutSec 1 | Out-Null; Start-Process '%URL%'; break}catch{Start-Sleep -Milliseconds 500}}"
)

node "packages\cli\dist\index.js" serve --port %PORT%

echo.
echo 服务已停止。
pause
exit /b 0

:already_running
echo 服务已在运行且构建已是最新：%URL%
if "%NO_OPEN%"=="0" start "" "%URL%"
exit /b 0

:port_foreign
echo [错误] 端口 %PORT% 已被其他程序占用，本次未启动。
echo 请关闭占用该端口的程序后重试。
pause
exit /b 1

:no_node
echo [错误] 未找到 Node.js，请先安装 Node.js 22 LTS 或更高版本。
pause
exit /b 1

:no_pnpm
echo [错误] 未找到 pnpm，请先安装 Node.js 22+ 并执行 corepack enable。
pause
exit /b 1

:fail
echo.
echo [失败] 启动未完成，请查看上方报错信息。
pause
exit /b 1

:parse_args
if "%~1"=="" exit /b 0
if /i "%~1"=="--no-open" set "NO_OPEN=1"
if /i "%~1"=="--rebuild" set "FORCE_BUILD=1"
shift
goto :parse_args