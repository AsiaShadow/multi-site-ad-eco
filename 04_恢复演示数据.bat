@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 (echo 请先安装 Node.js 22 或更高版本。 & pause & exit /b 1)
echo 此操作将停止项目服务，归档当前演示和测试数据库，重新创建初始数据。
set "ECO_RESET_CONFIRM="
set /p "ECO_RESET_CONFIRM=确认恢复请输入 RESET 并回车，直接回车则取消 " 
if not "%ECO_RESET_CONFIRM%"=="RESET" exit /b 0
echo 正在处理，请勿关闭窗口…
node tools/launcher.mjs reset
if errorlevel 1 (echo 操作未完成，请查看上方信息。 & pause & exit /b 1)
start "" "http://localhost:18280/ads/"
endlocal
