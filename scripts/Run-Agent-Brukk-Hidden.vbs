Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptsDir = fso.GetParentFolderName(WScript.ScriptFullName)
repoRoot = fso.GetParentFolderName(scriptsDir)
serverDir = fso.BuildPath(repoRoot, "server")
entryFile = fso.BuildPath(serverDir, "dist\index.js")

shell.CurrentDirectory = serverDir
shell.Run "node """ & entryFile & """", 0, True
