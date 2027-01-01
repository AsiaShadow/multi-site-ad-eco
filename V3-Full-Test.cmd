@echo off
setlocal
cd /d "%~dp0"
set "TEMP=%CD%\.runtime"
set "TMP=%TEMP%"
node tools/v3-accept.mjs
if errorlevel 1 pause
