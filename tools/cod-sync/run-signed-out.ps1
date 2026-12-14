# GFS-COD-SYNC-003. Owner step: let the daily task run while signed out.
# Windows asks for the account password in its own dialog. It is handed to Task Scheduler only;
# this script does not write it to any file, log or screen.
param([string]$TaskName = 'FreeSeeds COD Sync')
$ErrorActionPreference = 'Stop'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -TaskName `"$TaskName`""
  return
}
try {
  $user = (Get-ScheduledTask -TaskName $TaskName).Principal.UserId
  $credential = Get-Credential -UserName $user -Message "Enter the Windows account password (not the PIN) so '$TaskName' can run while you are signed out."
  if (-not $credential) { 'Cancelled. Nothing changed.' }
  else {
    Set-ScheduledTask -TaskName $TaskName -User $credential.UserName -Password $credential.GetNetworkCredential().Password | Out-Null
    # Signed out, the Startup-folder entry never starts, so a second task checks for a missed run when Windows starts.
    $run = (Get-ScheduledTask -TaskName $TaskName).Actions[0]
    $startup = New-ScheduledTaskTrigger -AtStartup
    $startup.Delay = 'PT2M'
    Register-ScheduledTask -TaskName "$TaskName catch-up" -Force -Trigger $startup -User $credential.UserName -Password $credential.GetNetworkCredential().Password -RunLevel Limited `
      -Action (New-ScheduledTaskAction -Execute $run.Execute -Argument "$($run.Arguments) --catch-up" -WorkingDirectory $run.WorkingDirectory) `
      -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries) | Out-Null
    "Start-up catch-up registered: $((Get-ScheduledTask -TaskName "$TaskName catch-up").Principal.LogonType)"
    Start-ScheduledTask -TaskName $TaskName
    do { Start-Sleep -Seconds 3 } while ((Get-ScheduledTask -TaskName $TaskName).State -eq 'Running')
    $task = Get-ScheduledTask -TaskName $TaskName
    "Logon type: $($task.Principal.LogonType). Test run result: $((Get-ScheduledTaskInfo -TaskName $TaskName).LastTaskResult) (0 means success)."
  }
} catch { "Not changed: $($_.Exception.Message)" }
Read-Host 'Press Enter to close' | Out-Null
