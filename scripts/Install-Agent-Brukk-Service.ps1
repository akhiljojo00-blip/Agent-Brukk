$ErrorActionPreference = 'Stop'

$TaskName = 'AgentBrukkServer'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ServerDir = Join-Path $RepoRoot 'server'
$ServerEntry = Join-Path $ServerDir 'dist\index.js'
$WebIndex = Join-Path $RepoRoot 'web\dist\index.html'
$VbsWrapper = Join-Path $PSScriptRoot 'Run-Agent-Brukk-Hidden.vbs'

if (-not (Test-Path $ServerEntry)) {
  Write-Host 'Building Agent Brukk server...'
  Push-Location $RepoRoot
  try {
    npm run build:server
    if ($LASTEXITCODE -ne 0) { throw 'npm run build:server failed.' }
  } finally {
    Pop-Location
  }
}

if (-not (Test-Path $WebIndex)) {
  Write-Host 'Building Agent Brukk web UI...'
  Push-Location $RepoRoot
  try {
    npm run build:web
    if ($LASTEXITCODE -ne 0) { throw 'npm run build:web failed.' }
  } finally {
    Pop-Location
  }
}

$null = Get-Command node -ErrorAction Stop

# Stop any existing AgentBrukkServer task before re-registering
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

$Action = New-ScheduledTaskAction `
  -Execute 'wscript.exe' `
  -Argument "`"$VbsWrapper`"" `
  -WorkingDirectory $ServerDir

$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable

$Principal = New-ScheduledTaskPrincipal `
  -UserId "$env:USERDOMAIN\$env:USERNAME" `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Principal $Principal `
  -Description 'Runs Agent Brukk local coding workspace server silently in the background.' | Out-Null

Write-Host "Scheduled Task '$TaskName' registered. Starting..."
Start-ScheduledTask -TaskName $TaskName

$healthy = $false
for ($i = 0; $i -lt 10; $i++) {
  Start-Sleep -Seconds 1
  try {
    $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:3002/api/health' -UseBasicParsing -TimeoutSec 2
    if ($resp.StatusCode -eq 200) {
      $healthy = $true
      break
    }
  } catch {
    # Wait for server startup
  }
}

if (-not $healthy) {
  throw 'Agent Brukk did not respond with 200 OK on http://127.0.0.1:3002/api/health within 10 seconds.'
}

Write-Host 'Agent Brukk is running in the background at http://127.0.0.1:3002 (200 OK).' -ForegroundColor Green
