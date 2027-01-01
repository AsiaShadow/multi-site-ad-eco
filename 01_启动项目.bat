@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 (echo 请先安装 Node.js 22 或更高版本。 & pause & exit /b 1)
echo 正在处理，请勿关闭窗口…
node tools/launcher.mjs start
if errorlevel 1 (echo 操作未完成，请查看上方信息。 & pause & exit /b 1)
start "" "http://localhost:18280/ads/"
endlocal
