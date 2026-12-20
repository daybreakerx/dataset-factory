@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title Dataset Factory

set "PORT=5731"
set "URL=http://127.0.0.1:%PORT%"

rem ---- 参数：--no-open 不自动打开浏览器；--rebuild 强制重新构建 ----
set "NO_OPEN=0"
set "NEED_BUILD=0"
if /i "%~1"=="--no-open" set "NO_OPEN=1"
if /i "%~1"=="--rebuild" set "NEED_BUILD=1"

rem ---- 检查 Node.js ----
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 Node.js，请先安装 Node.js 22 LTS 或更高版本。
  pause
  exit /b 1
)

rem ---- 选择包管理器：优先 corepack pnpm（遵循 package.json 的 packageManager） ----
set "PNPM="
where corepack >nul 2>nul && set "PNPM=corepack pnpm"
if not defined PNPM (
  where pnpm >nul 2>nul && set "PNPM=pnpm"
)
if not defined PNPM (
  echo [错误] 未找到 pnpm，请先安装 Node.js 22+ 并执行 corepack enable。
  pause
  exit /b 1
)

rem ---- 服务已在运行则直接打开浏览器 ----
where curl >nul 2>nul && (
  curl -s -o nul --max-time 2 "%URL%/api/health"
  if not errorlevel 1 (
    echo 服务已在运行：%URL%
    if "%NO_OPEN%"=="0" start "" "%URL%"
    exit /b 0
  )
)

rem ---- 首次运行自动安装依赖 ----
if not exist "node_modules" (
  echo [1/2] 首次运行，正在安装依赖（pnpm install）...
  call %PNPM% install --frozen-lockfile
  if errorlevel 1 goto :fail
)

rem ---- 缺少构建产物时自动构建 ----
if not exist "packages\core\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\server\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\cli\dist\index.js" set "NEED_BUILD=1"
if not exist "packages\web\dist\index.html" set "NEED_BUILD=1"

if "%NEED_BUILD%"=="1" (
  echo [2/2] 正在构建项目（pnpm build）...
  call %PNPM% build
  if errorlevel 1 goto :fail
)

echo.
echo 正在启动 Dataset Factory...
echo 访问地址：%URL%
echo 按 Ctrl+C 可停止服务。
echo.

rem ---- 后台等待服务就绪后自动打开浏览器 ----
if "%NO_OPEN%"=="0" (
  start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{Invoke-WebRequest -UseBasicParsing -Uri '%URL%/api/health' -TimeoutSec 1 | Out-Null; Start-Process '%URL%'; break}catch{Start-Sleep -Milliseconds 500}}"
)

node "packages\cli\dist\index.js" serve --port %PORT%

echo.
echo 服务已停止。
pause
exit /b 0

:fail
echo.
echo [失败] 启动未完成，请查看上方报错信息。
pause
exit /b 1
