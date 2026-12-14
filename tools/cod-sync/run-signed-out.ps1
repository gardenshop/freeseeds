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
    Start-ScheduledTask -TaskName $TaskName
    do { Start-Sleep -Seconds 3 } while ((Get-ScheduledTask -TaskName $TaskName).State -eq 'Running')
    $task = Get-ScheduledTask -TaskName $TaskName
    "Logon type: $($task.Principal.LogonType). Test run result: $((Get-ScheduledTaskInfo -TaskName $TaskName).LastTaskResult) (0 means success)."
  }
} catch { "Not changed: $($_.Exception.Message)" }
Read-Host 'Press Enter to close' | Out-Null
