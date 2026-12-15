@echo off
chcp 65001 > nul
setlocal

set "EXE_PATH=%~dp0mermaid-markdown-editor.exe"
if not exist "%EXE_PATH%" (
  set "EXE_PATH=%~dp0build\bin\mermaid-markdown-editor.exe"
)
if not exist "%EXE_PATH%" (
  echo 実行ファイルが見つかりません: %~dp0mermaid-markdown-editor.exe
  echo 配布ZIPを同じフォルダに展開するか、ルートフォルダの wailsbuild.bat または npm run build:wails を実行してください。
  pause
  exit /b 1
)

set "PROG_ID=MermaidMarkdownEditor.Document"

reg add "HKCU\Software\Classes\%PROG_ID%" /ve /d "Markdown Document" /f > nul
reg add "HKCU\Software\Classes\%PROG_ID%\DefaultIcon" /ve /d "\"%EXE_PATH%\",0" /f > nul
reg add "HKCU\Software\Classes\%PROG_ID%\shell\open\command" /ve /d "\"%EXE_PATH%\" \"%%1\"" /f > nul

reg add "HKCU\Software\Classes\.md" /ve /d "%PROG_ID%" /f > nul
reg add "HKCU\Software\Classes\.md\OpenWithProgids" /v "%PROG_ID%" /t REG_NONE /f > nul
reg add "HKCU\Software\Classes\.markdown" /ve /d "%PROG_ID%" /f > nul
reg add "HKCU\Software\Classes\.markdown\OpenWithProgids" /v "%PROG_ID%" /t REG_NONE /f > nul

reg add "HKCU\Software\Classes\Applications\mermaid-markdown-editor.exe\shell\open\command" /ve /d "\"%EXE_PATH%\" \"%%1\"" /f > nul
reg add "HKCU\Software\Classes\Applications\mermaid-markdown-editor.exe\SupportedTypes" /v ".md" /t REG_SZ /d "" /f > nul
reg add "HKCU\Software\Classes\Applications\mermaid-markdown-editor.exe\SupportedTypes" /v ".markdown" /t REG_SZ /d "" /f > nul

powershell -NoProfile -Command "$code='[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);'; $t=Add-Type -MemberDefinition $code -Name WinShell -Namespace WailsAssoc -PassThru; $t::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)" > nul 2>&1

echo .md および .markdown を %EXE_PATH% に関連付けました。
echo Windows 11 で既存アプリが優先される場合は、.md を右クリックして「プログラムから開く」から Mermaid Markdown Editor を選択してください。
pause
