@echo off
chcp 65001 > nul
setlocal
cd /d "%~dp0"

echo [1/1] Go (Wails) build lite desktop application...
call npm run build:wails
if errorlevel 1 (
  echo.
  echo An error occurred during the build.
  pause
  exit /b 1
)

echo.
echo Completed: %~dp0wails\build\bin\mermaid-flow-editor.exe
echo To associate .md files, run:
echo   %~dp0wails\register-file-association.bat
echo.
pause
