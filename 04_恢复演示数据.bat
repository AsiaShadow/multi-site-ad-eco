@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
echo 此操作将停止项目服务，归档当前演示和测试数据库，重新创建初始数据。
set "ECO_RESET_CONFIRM="
set /p "ECO_RESET_CONFIRM=确认恢复请输入 RESET 并回车，直接回车则取消 " 
if not "%ECO_RESET_CONFIRM%"=="RESET" exit /b 0
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\deploy.ps1" -Action reset
if errorlevel 1 (
  echo 操作未完成，请查看上方提示和 .runtime\deploy.log
  if not "%ECO_NO_OPEN%"=="1" pause
  exit /b 1
)
endlocal
