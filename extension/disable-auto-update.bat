@echo off
setlocal
set "TASK_NAME=KCompilerExtensionAutoUpdate"
echo Removing scheduled task: %TASK_NAME%...
schtasks /Delete /F /TN "%TASK_NAME%"
echo.
pause
