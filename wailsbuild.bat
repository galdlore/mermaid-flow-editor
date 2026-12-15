@echo off
setlocal
cd /d "%~dp0"

echo [1/1] Building Go (Wails) lightweight desktop app...
call npm run build:wails
if errorlevel 1 (
  echo.
  echo Build failed with an error.
  pause
  exit /b 1
)

echo.
echo Build succeeded: %~dp0wails\build\bin\mermaid-markdown-editor.exe
echo To associate .md files with this app, run:
echo   %~dp0wails\register-file-association.bat
echo.
pause
