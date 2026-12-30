@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-extension.ps1" %*
set "EXITCODE=%ERRORLEVEL%"
echo %* | findstr /I "\-Silent" >nul
if errorlevel 1 (
  echo.
  pause
)
exit /b %EXITCODE%
