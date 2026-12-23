Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)

Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = appDir
electronExe = appDir & "\node_modules\electron\dist\electron.exe"

If fso.FileExists(electronExe) Then
  WshShell.Run """" & electronExe & """ .", 0, False
Else
  MsgBox "Electron binary not found. Please run 'npm install' in this folder first (requires Node.js).", 48, "Constellation Lyrics"
End If
