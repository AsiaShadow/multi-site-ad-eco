@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\deploy.ps1" -Action deploy
if errorlevel 1 (
  echo 操作未完成，请查看上方提示和 .runtime\deploy.log
  if not "%ECO_NO_OPEN%"=="1" pause
  exit /b 1
)
endlocal
