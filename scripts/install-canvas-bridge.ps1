param([Parameter(Mandatory = $true)][string]$DataDirectory)
$ErrorActionPreference = 'Stop'
if (!(Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required.' }
if (Get-ScheduledTask -TaskName 'LifeOS Canvas Sync' -ErrorAction SilentlyContinue) { throw 'A LifeOS Canvas Sync task already exists; remove it before reinstalling.' }
$workspace = (Get-Clipboard -Raw).Trim()
if ($workspace -notmatch '^[a-zA-Z0-9_-]{8,128}$') { throw 'Copy the private workspace key from LifeOS settings first.' }
New-Item -ItemType Directory -Path $DataDirectory -Force | Out-Null
$keyFile = Join-Path (Resolve-Path -LiteralPath $DataDirectory).Path 'workspace.key'
$workspace | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $keyFile
$workspace = $null
foreach ($name in @('run-canvas-bridge.ps1', 'canvas-bridge.mjs', 'canvas-bridge-plan.mjs')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $DataDirectory $name)
}
$runner = (Resolve-Path -LiteralPath (Join-Path $DataDirectory 'run-canvas-bridge.ps1')).Path
$powershell = Join-Path $PSHOME 'powershell.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $runner + '" -KeyFile "' + $keyFile + '"'
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'LifeOS Canvas Sync' -Action $action -Trigger $trigger -Settings $settings -Description 'Sync unfinished Canvas assignments to LifeOS.' | Out-Null
Write-Host 'Canvas sync scheduled every 15 minutes while this computer is awake.'
