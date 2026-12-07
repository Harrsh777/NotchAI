# NotchAI media helper: bridges Windows Global System Media Transport Controls (GSMTC) to the app.
# Emits one JSON line on stdout whenever media state changes.
# Accepts commands on stdin: "toggle" | "next" | "prev" | "quit". Exits when stdin closes.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$type) {
  $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $null = $t.Wait(3000)
  $t.Result
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($mgrType::RequestAsync()) $mgrType

# Read stdin on a background runspace so the poll loop never blocks.
$queue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'
$rs = [runspacefactory]::CreateRunspace(); $rs.Open()
$rs.SessionStateProxy.SetVariable('q', $queue)
$reader = [powershell]::Create(); $reader.Runspace = $rs
$null = $reader.AddScript({
    while ($true) {
      $l = [Console]::In.ReadLine()
      if ($null -eq $l) { $q.Enqueue('quit'); break }
      $q.Enqueue($l)
    }
  })
$null = $reader.BeginInvoke()

function Get-Art($props) {
  try {
    if ($null -eq $props.Thumbnail) { return $null }
    $ras = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $s = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ras)
    $ms = New-Object System.IO.MemoryStream
    $s.CopyTo($ms)
    $ct = $ras.ContentType; if (-not $ct) { $ct = 'image/png' }
    return "data:$ct;base64," + [Convert]::ToBase64String($ms.ToArray())
  } catch { return $null }
}

$lastJson = ''; $lastArtKey = ''; $art = $null
while ($true) {
  $cmd = $null; $quit = $false
  while ($queue.TryDequeue([ref]$cmd)) {
    if ($cmd -eq 'quit') { $quit = $true; break }
    $s = $mgr.GetCurrentSession()
    if ($s) {
      switch ($cmd.Trim()) {
        'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
        'next' { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
        'prev' { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
      }
    }
  }
  if ($quit) { break }

  $s = $mgr.GetCurrentSession()
  if ($null -eq $s) { $state = @{ active = $false } }
  else {
    $p = Await ($s.TryGetMediaPropertiesAsync()) $propsType
    $pb = $s.GetPlaybackInfo()
    $artKey = "$($s.SourceAppUserModelId)|$($p.Title)|$($p.Artist)"
    if ($artKey -ne $lastArtKey) { $art = Get-Art $p; $lastArtKey = $artKey }
    $state = @{
      active  = $true
      app     = $s.SourceAppUserModelId
      title   = $p.Title
      artist  = $p.Artist
      album   = $p.AlbumTitle
      playing = ($pb.PlaybackStatus.ToString() -eq 'Playing')
      art     = $art
    }
  }
  $json = $state | ConvertTo-Json -Compress
  if ($json -ne $lastJson) {
    [Console]::Out.WriteLine($json); [Console]::Out.Flush(); $lastJson = $json
  }
  Start-Sleep -Milliseconds 700
}
