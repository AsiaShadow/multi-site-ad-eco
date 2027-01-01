@echo off
setlocal DisableDelayedExpansion
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File ".\windows\bootstrap.ps1" -Action ACTION
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo AdEco: operation failed. See above.
if not "%ADECO_NO_PAUSE%"=="1" pause
exit /b %RESULT%
