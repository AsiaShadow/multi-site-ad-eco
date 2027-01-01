@echo off
setlocal
cd /d "%~dp0"
node tools/v4-full.mjs %*
if errorlevel 1 (
 if "%~1"=="" pause
 exit /b 1
)
