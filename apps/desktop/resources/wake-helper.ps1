# NotchAI wake-word helper: listens for "Hey Luma" with Windows' built-in OFFLINE speech recognizer.
# No audio leaves the PC. Emits one JSON line per detection: {"type":"wake","confidence":0.9,"rest":"save this"}
# Usage: wake-helper.ps1 [-Culture en-US] [-Threshold 0.6] [-Wav file.wav (testing)]
param([string]$Culture = "en-US", [double]$Threshold = 0.6, [string]$Wav = "")
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech

function Emit($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

try {
  $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq $Culture }
  if (-not $installed) { $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -like 'en-*' } | Select-Object -First 1 }
  if (-not $installed) { Emit @{ type = 'error'; message = 'No offline speech recognizer is installed (Windows Settings > Time & language > Speech).' }; exit 2 }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($installed.Culture)

  # Wake phrases as their own grammar...
  $choices = New-Object System.Speech.Recognition.Choices
  $choices.Add([string[]]@('hey luma', 'hi luma', 'okay luma', 'ok luma'))
  $gb = New-Object System.Speech.Recognition.GrammarBuilder($choices)
  $gb.Culture = $installed.Culture
  $wake = New-Object System.Speech.Recognition.Grammar($gb)
  $wake.Name = 'wake'
  $engine.LoadGrammar($wake)
  # ...competing with free dictation, which absorbs ordinary speech so random words don't trigger the wake phrase.
  $dict = New-Object System.Speech.Recognition.DictationGrammar
  $dict.Name = 'dictation'
  $engine.LoadGrammar($dict)

  if ($Wav) { $engine.SetInputToWaveFile($Wav) } else { $engine.SetInputToDefaultAudioDevice() }
  Emit @{ type = 'ready'; culture = $installed.Culture.Name }

  $pattern = '^(hey|hi|okay|ok)[\s,]+(luma|looma|luna|lumа|loomer)\b[\s,.!]*(.*)$'
  while ($true) {
    try { $r = $engine.Recognize() } catch { if ($Wav) { break } else { throw } }
    if ($null -eq $r) {
      if ($Wav) { break }   # end of test file
      continue
    }
    $text = $r.Text
    if ($r.Grammar.Name -eq 'wake' -and $r.Confidence -ge $Threshold) {
      Emit @{ type = 'wake'; confidence = [math]::Round($r.Confidence, 2); rest = '' }
    } elseif ($text -match $pattern -and $r.Confidence -ge ($Threshold - 0.15)) {
      Emit @{ type = 'wake'; confidence = [math]::Round($r.Confidence, 2); rest = $Matches[3] }
    }
  }
} catch {
  Emit @{ type = 'error'; message = $_.Exception.Message }
  exit 1
}
