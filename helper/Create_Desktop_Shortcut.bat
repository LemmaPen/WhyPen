@echo off
chcp 65001 >nul
set "HELPER_DIR=%~dp0"
set "VBS_PATH=%HELPER_DIR%WhyPen_Helper.vbs"
set "SHORTCUT=%USERPROFILE%\Desktop\WhyPen Helper.lnk"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%VBS_PATH%\"'; $s.WorkingDirectory = '%HELPER_DIR%..'; $s.Description = 'WhyPen Local CLI & Markdown Tray Helper'; $s.Save()"

echo.
echo [OK] Created Desktop Shortcut: %SHORTCUT%
echo Double-click "WhyPen Helper" on your Desktop anytime (no console window).
echo.
pause
