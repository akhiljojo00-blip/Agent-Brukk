$ErrorActionPreference = 'Stop'

$TaskName = 'AgentBrukkServer'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ServerEntryPattern = [Regex]::Escape((Join-Path $RepoRoot 'server\dist\index.js'))

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed Scheduled Task '$TaskName'."
} else {
  Write-Host "Scheduled Task '$TaskName' is not registered."
}

$nodeProcs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue
foreach ($proc in $nodeProcs) {
  if ($proc.CommandLine -and $proc.CommandLine -match $ServerEntryPattern) {
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped background Agent Brukk node.exe (PID $($proc.ProcessId))."
  }
}

Write-Host 'Agent Brukk background service uninstalled.' -ForegroundColor Yellow
