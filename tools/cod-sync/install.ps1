# GFS-COD-SYNC-001 installer. Run from this folder as the Windows user who will run the task.
#   -UploadFile <path>  write the new shared secret there once, for "wrangler versions upload --secrets-file".
# The secret is stored encrypted for this Windows account. Delete the upload file as soon as it has been used.
param(
  [string]$Root = 'F:\FreeSeeds-COD-Sync',
  [string]$Workbook = 'F:\Free Seeds Order\hoja seeds\Dispatch list OCT26-Dec27.xlsx',
  [string]$Endpoint = 'https://getfreeseeds-api-staging.get-free-seeds.workers.dev/api/cod-sync/v1',
  [string]$UploadFile,
  [string]$TaskName = 'FreeSeeds COD Sync',
  # Register the task again from scratch. This drops any stored Windows password and security settings.
  [switch]$ResetTask
)
$ErrorActionPreference = 'Stop'
foreach ($folder in 'app', 'config', 'state', 'logs', 'reports') { New-Item -ItemType Directory -Force (Join-Path $Root $folder) | Out-Null }
# Only this account and the system may read the folder: it holds the secret and payment reports.
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls $Root /inheritance:r /grant:r "${me}:(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null

Copy-Item (Join-Path $PSScriptRoot 'sync.mjs'), (Join-Path $PSScriptRoot 'lib.mjs'), (Join-Path $PSScriptRoot 'package.json'), (Join-Path $PSScriptRoot 'package-lock.json'), (Join-Path $PSScriptRoot 'run-signed-out.ps1') (Join-Path $Root 'app') -Force
Push-Location (Join-Path $Root 'app')
try {
  # npm writes warnings to the error stream; under a redirect Windows PowerShell would stop halfway through the install.
  $ErrorActionPreference = 'Continue'
  npm ci --ignore-scripts --omit=dev --no-audit --no-fund | Out-Null
  if ($LASTEXITCODE) { throw 'npm ci failed' }
  node -e "require('exceljs')"
  if ($LASTEXITCODE) { throw 'The spreadsheet library does not load. Run the installer again.' }
} finally { $ErrorActionPreference = 'Stop'; Pop-Location }

$utf8 = New-Object System.Text.UTF8Encoding $false
[IO.File]::WriteAllText((Join-Path $Root 'config\config.json'), (@{ workbook = $Workbook; endpoint = $Endpoint } | ConvertTo-Json), $utf8)

$secretFile = Join-Path $Root 'config\secret.dpapi'
if ($UploadFile) {
  Add-Type -AssemblyName System.Security
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  [IO.File]::WriteAllBytes($secretFile, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($secret), $null, 'CurrentUser'))
  [IO.File]::WriteAllText($UploadFile, (@{ COD_SYNC_SECRET = $secret } | ConvertTo-Json), $utf8)
}

$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument "--headless `"$node`" `"$(Join-Path $Root 'app\sync.mjs')`"" -WorkingDirectory (Join-Path $Root 'app')
# Once a day. A run missed because the computer was off starts when it can. No retry loop, never two at once.
$trigger = New-ScheduledTaskTrigger -Daily -At '23:00'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing -and -not $ResetTask) {
  # The owner may have set the task to run while signed out. Registering again would silently undo that.
  $same = $existing.Actions[0].Execute -eq $action.Execute -and $existing.Actions[0].Arguments -eq $action.Arguments
  $note = 'existing task kept, with its security settings and schedule'
  if (-not $same) { Write-Warning "Task '$TaskName' starts a different program. Correct it in Task Scheduler, or run again with -ResetTask."; $note = 'existing task NOT changed' }
} else {
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force -Description 'Free Seeds: daily COD received synchronisation (GFS-COD-SYNC-001). Reads the dispatch workbook only.' | Out-Null
  $note = 'task registered daily at 23:00'
}
"installed $Root; task '$TaskName': $note (time zone $((Get-TimeZone).Id))"

# Windows did not catch up a missed run in testing, so signing in also checks. It does nothing if the last 23:00 run succeeded.
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) "$TaskName catch-up.lnk"))
$link.TargetPath = "$env:SystemRoot\System32\conhost.exe"
$link.Arguments = "$($action.Arguments) --catch-up"
$link.WorkingDirectory = Join-Path $Root 'app'
$link.Save()
"sign-in catch-up: $($link.FullName)"
