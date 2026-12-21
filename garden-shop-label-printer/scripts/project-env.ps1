# LP-087: dot-source in a PowerShell session before running project builds/tests so child processes
# (vite, tsc, vitest, Chrome) write temporary files under the F: workspace instead of C:.
#   . .\scripts\project-env.ps1
# Affects ONLY the current session. System-wide TEMP/TMP are not changed.
$ws = if ($env:LP_WORKSPACE) { $env:LP_WORKSPACE } else { 'F:\Garden-Shop-Label-Printer-Workspace' }
foreach ($d in 'tmp', 'evidence', 'pdf', 'cache') { New-Item -ItemType Directory -Force (Join-Path $ws $d) | Out-Null }
$env:TEMP = Join-Path $ws 'tmp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:LP_WORKSPACE = $ws
Write-Host "Project temp: $env:TEMP"
