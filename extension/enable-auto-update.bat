@echo off
setlocal
set "TASK_NAME=KCompilerExtensionAutoUpdate"
set "PS_SCRIPT=%~dp0update-extension.ps1"
set "TASK_CMD=powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%PS_SCRIPT%\" -Silent"

echo Registering scheduled task: %TASK_NAME% (every 3 hours, no admin required)...
schtasks /Create /F /SC HOURLY /MO 3 /TN "%TASK_NAME%" /TR "%TASK_CMD%"
if errorlevel 1 (
  echo Failed to register scheduled task.
  pause
  exit /b 1
)

echo Running initial update check...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
echo.
echo Auto-update enabled! Use disable-auto-update.bat to remove it.
pause
