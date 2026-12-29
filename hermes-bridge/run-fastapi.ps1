# Keeps the bridge running. Started by start-fastapi.cmd (task Hexis-FastAPI).
#
# When the laptop is shut down and started again, Windows keeps this process
# tree but remounts drive D:. The old Python then still exists, but crashes on
# the first request. So ask the server for an answer instead of only checking
# that it exists. PowerShell itself is on C: and has this script in memory.
param(
    [int]$Port = 8765,
    [string]$BindAddress = '0.0.0.0',
    [int]$IntervalSeconds = 15,
    [int]$TimeoutSeconds = 10,
    [int]$StartupSeconds = 120,
    [string]$LogDir = (Join-Path $PSScriptRoot 'logs')
)

$root = $PSScriptRoot
$maxFailures = 3

# Do not keep a handle to a folder on D:.
Set-Location $env:SystemRoot
[Environment]::CurrentDirectory = $env:SystemRoot

$mutex = New-Object System.Threading.Mutex($false, "Global\HexisFastAPI-$Port")
try {
    if (-not $mutex.WaitOne(0)) { exit 0 }
} catch [System.Threading.AbandonedMutexException] {
    # The previous watcher was killed. This one takes over.
}

function Write-Log([string]$Message) {
    $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Message
    try {
        $null = New-Item -ItemType Directory -Force $LogDir -ErrorAction Stop
        Add-Content -Path (Join-Path $LogDir 'fastapi-watch.log') -Value $line -ErrorAction Stop
    } catch {
        # D: may be missing for a moment. Watching goes on.
    }
}

function Get-Server {
    Get-CimInstance Win32_Process | Where-Object {
        $_.CommandLine -match "app\.main:app .*--port $Port(\s|`"|$)"
    }
}

function Test-Server {
    try {
        $request = [System.Net.WebRequest]::Create("http://127.0.0.1:$Port/api/alive")
        $request.Timeout = $TimeoutSeconds * 1000
        $request.Proxy = $null
        $request.KeepAlive = $false
        $response = $request.GetResponse()
        $response.Close()
        return $true
    } catch {
        return $false
    }
}

function Restart-Server([string]$Reason) {
    Write-Log "Starting server: $Reason"
    Get-Server | ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }

    $python = Join-Path $root 'venv\Scripts\python.exe'
    $log = Join-Path $LogDir 'fastapi-autostart.log'
    $command = "`"$python`" -m uvicorn app.main:app --host $BindAddress --port $Port >> `"$log`" 2>&1"

    try {
        Start-Process $env:ComSpec -ArgumentList "/c `"$command`"" -WorkingDirectory $root -WindowStyle Hidden -ErrorAction Stop
    } catch {
        Write-Log "Could not start: $($_.Exception.Message)"
    }
}

$ready = $false
$failures = 0
$startedAt = [DateTime]::MinValue

while ($true) {
    if (Test-Server) {
        if (-not $ready) { Write-Log 'Server answers' }
        $ready = $true
        $failures = 0
    } else {
        $failures += 1
        $starting = -not $ready -and ((Get-Date) - $startedAt).TotalSeconds -lt $StartupSeconds

        $reason = if (-not (Get-Server)) {
            'not running'
        } elseif (-not $starting -and $failures -ge $maxFailures) {
            "no answer, $failures times"
        }

        if ($reason) {
            Restart-Server $reason
            $ready = $false
            $failures = 0
            $startedAt = Get-Date
        }
    }

    Start-Sleep -Seconds $IntervalSeconds
}
