Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = appDir & "\node_modules\electron\dist\electron.exe"

If Not fso.FileExists(electronExe) Then
  MsgBox "Please make sure the full folder (including node_modules) was extracted first.", 48, "Constellation Lyrics"
  WScript.Quit 1
End If

Set WshShell = CreateObject("WScript.Shell")
startupDir = WshShell.SpecialFolders("Startup")
Set lnk = WshShell.CreateShortcut(startupDir & "\Constellation Lyrics.lnk")
lnk.TargetPath = electronExe
lnk.Arguments = ". --hidden"
lnk.WorkingDirectory = appDir
lnk.WindowStyle = 7
lnk.Save

MsgBox "Auto-start enabled! Constellation Lyrics will now start silently in your System Tray when Windows boots.", 64, "Constellation Lyrics"
