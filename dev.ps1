$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$frontend = Join-Path $root 'frontend'

if (-not (Test-Path -LiteralPath $python)) {
    throw 'Ambiente Python non trovato: crea prima .venv e installa le dipendenze.'
}
if (-not (Test-Path -LiteralPath (Join-Path $frontend 'node_modules'))) {
    throw 'Dipendenze frontend mancanti: esegui npm install nella cartella frontend.'
}

$backendProcess = $null
$frontendProcess = $null
try {
    $backendProcess = Start-Process -FilePath $python -ArgumentList @('-m', 'uvicorn', 'app:app', '--reload', '--port', '8000') -WorkingDirectory $root -PassThru -NoNewWindow

    $ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        $backendProcess.Refresh()
        if ($backendProcess.HasExited) { throw "Backend terminato durante l'avvio (exit $($backendProcess.ExitCode))." }
        try {
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/health/live' -TimeoutSec 2
            if ($health.status -eq 'ok') { $ready = $true; break }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Backend non pronto dopo 20 secondi.' }

    $frontendProcess = Start-Process -FilePath 'npm.cmd' -ArgumentList @('run', 'dev', '--', '--host', '127.0.0.1') -WorkingDirectory $frontend -PassThru -NoNewWindow

    Write-Host 'Backend:  http://127.0.0.1:8000'
    Write-Host 'Frontend: http://127.0.0.1:5173'
    Write-Host 'Premi Ctrl+C per arrestare entrambi.'

    while (-not $backendProcess.HasExited -and -not $frontendProcess.HasExited) {
        Start-Sleep -Milliseconds 500
        $backendProcess.Refresh()
        $frontendProcess.Refresh()
    }
    if ($backendProcess.HasExited) { throw "Backend terminato (exit $($backendProcess.ExitCode))." }
    if ($frontendProcess.HasExited) { throw "Frontend terminato (exit $($frontendProcess.ExitCode))." }
}
finally {
    foreach ($process in @($frontendProcess, $backendProcess)) {
        if ($null -ne $process -and -not $process.HasExited) {
            & taskkill.exe /PID $process.Id /T /F *> $null
        }
    }
}
