' WhyPen Mini Tray Helper — Double-click to run with ZERO black console window.
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

helperDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = helperDir & "\whypen-tray.ps1"

extraArg = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "--no-browser" Then
    extraArg = " -NoBrowser"
  End If
End If

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """" & extraArg
shell.Run cmd, 0, False
