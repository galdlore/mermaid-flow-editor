@echo off
chcp 65001 > nul
setlocal
cd /d "%~dp0"

echo [1/1] Go (Wails) 軽量デスクトップ版をビルドしています...
call npm run build:wails
if errorlevel 1 (
  echo.
  echo ビルド中にエラーが発生しました。
  pause
  exit /b 1
)

echo.
echo 完了しました: %~dp0wails\build\bin\mermaid-markdown-editor.exe
echo .md ファイルの関連付けを行う場合は、以下を実行してください:
echo   %~dp0wails\register-file-association.bat
echo.
pause
