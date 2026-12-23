$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($WinRtTask, $ResultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null

$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

$lastThumbKey = ""
$lastThumbBase64 = ""
$cmdFile = Join-Path $env:TEMP "constellation_smtc_cmd.txt"

while ($true) {
    try {
        $sessions = $manager.GetSessions()
        $session = $null

        if ($sessions -and $sessions.Count -gt 0) {
            # Prefer Spotify session if available
            foreach ($s in $sessions) {
                if ($s.SourceAppUserModelId -match 'Spotify') {
                    $session = $s
                    break
                }
            }
            if (-not $session) {
                $session = $manager.GetCurrentSession()
            }
            if (-not $session) {
                $session = $sessions[0]
            }
        }

        if ($session -and (Test-Path $cmdFile)) {
            $cmd = (Get-Content $cmdFile -Raw -ErrorAction SilentlyContinue)
            Remove-Item $cmdFile -Force -ErrorAction SilentlyContinue
            if ($cmd) {
                $cmd = $cmd.Trim()
                if ($cmd -eq 'next') {
                    Await ($session.TrySkipNextAsync()) ([bool]) | Out-Null
                    Start-Sleep -Milliseconds 120
                } elseif ($cmd -eq 'prev') {
                    Await ($session.TrySkipPreviousAsync()) ([bool]) | Out-Null
                    Start-Sleep -Milliseconds 120
                } elseif ($cmd -eq 'toggle') {
                    Await ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null
                    Start-Sleep -Milliseconds 120
                }
            }
        }

        if (-not $session) {
            Write-Output '{"active":false}'
            [Console]::Out.Flush()
            Start-Sleep -Milliseconds 600
            continue
        }

        $playback = $session.GetPlaybackInfo()
        $timeline = $session.GetTimelineProperties()
        $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])

        $title = if ($props.Title) { $props.Title } else { "" }
        $artist = if ($props.Artist) { $props.Artist } else { "" }
        $album = if ($props.AlbumTitle) { $props.AlbumTitle } else { "" }
        $status = if ($playback) { $playback.PlaybackStatus.ToString() } else { "Unknown" }
        $appId = if ($session.SourceAppUserModelId) { $session.SourceAppUserModelId } else { "" }

        $posMs = if ($timeline) { [math]::Round($timeline.Position.TotalMilliseconds) } else { 0 }
        $durMs = if ($timeline) { [math]::Round($timeline.EndTime.TotalMilliseconds) } else { 0 }
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $updatedMs = if ($timeline -and $timeline.LastUpdatedTime.Year -ge 2000) { $timeline.LastUpdatedTime.ToUnixTimeMilliseconds() } else { $nowMs }

        # Only read thumbnail when track changes to keep CPU near zero
        $thumbKey = "$title|$artist|$album"
        if ($thumbKey -ne $lastThumbKey) {
            $lastThumbKey = $thumbKey
            $lastThumbBase64 = ""
            if ($props.Thumbnail) {
                try {
                    $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
                    if ($stream -and $stream.Size -gt 0 -and $stream.Size -lt 2000000) {
                        $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
                        $bytesLoaded = Await ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])
                        $bytes = New-Object byte[] $bytesLoaded
                        $reader.ReadBytes($bytes)
                        $lastThumbBase64 = [Convert]::ToBase64String($bytes)
                        $reader.Dispose()
                        $stream.Dispose()
                    }
                } catch {}
            }
        }

        $payload = @{
            active = $true
            appId = $appId
            title = $title
            artist = $artist
            album = $album
            status = $status
            positionMs = $posMs
            durationMs = $durMs
            lastUpdatedMs = $updatedMs
            nowMs = $nowMs
            thumbnail = $lastThumbBase64
        }

        Write-Output ($payload | ConvertTo-Json -Compress)
        [Console]::Out.Flush()
    } catch {
        Write-Output '{"active":false,"error":true}'
        [Console]::Out.Flush()
    }
    Start-Sleep -Milliseconds 250
}
