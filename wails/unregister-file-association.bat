@echo off
setlocal

set "PROG_ID=MermaidMarkdownEditor.Document"

reg delete "HKCU\Software\Classes\%PROG_ID%" /f > nul 2>&1
reg delete "HKCU\Software\Classes\.md\OpenWithProgids" /v "%PROG_ID%" /f > nul 2>&1
reg delete "HKCU\Software\Classes\.markdown\OpenWithProgids" /v "%PROG_ID%" /f > nul 2>&1

for /f "tokens=3" %%A in ('reg query "HKCU\Software\Classes\.md" /ve 2^>nul ^| findstr /i "%PROG_ID%"') do (
  reg delete "HKCU\Software\Classes\.md" /ve /f > nul 2>&1
)
for /f "tokens=3" %%A in ('reg query "HKCU\Software\Classes\.markdown" /ve 2^>nul ^| findstr /i "%PROG_ID%"') do (
  reg delete "HKCU\Software\Classes\.markdown" /ve /f > nul 2>&1
)

reg delete "HKCU\Software\Classes\Applications\mermaid-markdown-editor.exe" /f > nul 2>&1

powershell -NoProfile -Command "$code='[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);'; $t=Add-Type -MemberDefinition $code -Name WinShell -Namespace WailsAssoc -PassThru; $t::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)" > nul 2>&1

echo Removed .md and .markdown file association settings.
pause
