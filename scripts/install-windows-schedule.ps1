# Registers a 100% FREE, ZERO-TOKEN daily 9:00 AM Windows Task Scheduler job
# that runs `npm.cmd run cli -- followups --draft` locally on your PC.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/install-windows-schedule.ps1

param(
  [string]$Time = "09:00",
  [switch]$Uninstall
)

$TaskName = "ColdOutreachDailyFollowups"
$WorkDir = (Resolve-Path "$PSScriptRoot\..").Path

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed Windows Scheduled Task '$TaskName'."
  exit 0
}

$Action = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument "/c npm.cmd run cli -- followups --draft >> `"$WorkDir\data\followups.log`" 2>&1" `
  -WorkingDirectory $WorkDir

$Trigger = New-ScheduledTaskTrigger -Daily -At $Time
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "100% local, zero-token daily follow-up drafter for Cold Outreach System" `
  -Force | Out-Null

Write-Host "Installed Windows Scheduled Task '$TaskName' (Daily at $Time, zero tokens, zero Pro plan required)."
Write-Host "Logs will be written to: $WorkDir\data\followups.log"
