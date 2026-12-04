# QuantumVault AI - generate bundled narration.
#
# Free, local, offline: Piper TTS (MIT, https://github.com/rhasspy/piper,
# release 2023.11.14-2, Windows build) with one of the voices below
# (rhasspy/piper-voices repository, MIT; licence of each voice's training
# data from its MODEL_CARD):
#
#   norman  en_US-norman-medium  US English male, LibriVox audiobook recordings, public domain
#   john    en_US-john-medium    US English male, LibriVox audiobook recordings, public domain
#
# -Sample  renders only the Chapter 1 opening lines to .tools\samples\<voice>.wav
#          for listening; nothing is written to public/ and no manifest is changed.
# (full)   renders every narration line from src/experience/chapters.js (the
#          spoken form `say` where present) to public/assets/narration/, then
#          writes manifest.json listing only the files actually generated.
#
# Delivery: -LengthScale 1.12 (about 12 % slower) and -SentenceSilence 0.6 s
# (dramatic pauses inside a line). Nothing is uploaded anywhere.
#
# Usage (from the frontend folder; process-scoped policy only):
#   powershell -ExecutionPolicy Bypass -File scripts\generate-narration.ps1 -Voice norman -Sample
#   powershell -ExecutionPolicy Bypass -File scripts\generate-narration.ps1 -Voice norman
# See public/assets/narration/README.md for the one-time download steps.

param(
  [ValidateSet('norman', 'john')] [string]$Voice = 'norman',
  [switch]$Sample,
  [double]$LengthScale = 1.12,
  [double]$SentenceSilence = 0.6,
  [string]$Piper = (Join-Path $PSScriptRoot '..\.tools\piper\piper.exe')
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)  # text piped to piper.exe as UTF-8

$voices = @{
  norman = @{ model = 'en_US-norman-medium'; path = 'en/en_US/norman/medium'; data = 'LibriVox recordings, public domain' }
  john   = @{ model = 'en_US-john-medium';   path = 'en/en_US/john/medium';   data = 'LibriVox recordings, public domain' }
}
$v = $voices[$Voice]
$frontend = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Model = Join-Path $frontend ".tools\voices\$($v.model).onnx"

if (-not (Test-Path $Piper)) { throw "Piper not found at $Piper" }
if (-not (Test-Path $Model)) { throw "Voice model not found at $Model" }
if (-not (Test-Path "$Model.json")) { throw "Voice config not found at $Model.json" }

Push-Location $frontend
try {
  $json = node --input-type=module -e "const { CHAPTERS } = await import('./src/experience/chapters.js'); const lines = CHAPTERS.flatMap((c) => c.scenes.flatMap((s) => s.narration)).map((l) => ({ id: l.id, say: l.say || l.text })); process.stdout.write(JSON.stringify(lines))"
  if ($LASTEXITCODE -ne 0) { throw 'Could not read the narration lines from chapters.js' }
} finally {
  Pop-Location
}
$lines = @($json | ConvertFrom-Json)

function Invoke-Piper([string]$text, [string]$file) {
  $text | & $Piper --model $Model --output_file $file --length_scale $LengthScale --sentence_silence $SentenceSilence
  if ($LASTEXITCODE -ne 0) { throw "Piper failed for $file" }
  if (-not (Test-Path $file)) { throw "Piper produced no file $file" }
}

if ($Sample) {
  $dir = Join-Path $frontend '.tools\samples'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $text = ($lines | Where-Object { $_.id -like 'c1-descent-*' -or $_.id -eq 'c1-handshake-1' } | ForEach-Object { $_.say }) -join ' '
  $file = Join-Path $dir "$Voice.wav"
  Invoke-Piper $text $file
  Write-Host "Sample written to $file (not part of the site)."
  return
}

$out = Join-Path $frontend 'public\assets\narration'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$map = [ordered]@{}
foreach ($l in $lines) {
  if ($l.id -notmatch '^[a-z0-9-]+$') { throw "Unexpected line id $($l.id)" }
  $file = "$($l.id).wav"
  Write-Host "Generating $file"
  Invoke-Piper $l.say (Join-Path $out $file)
  $map[$l.id] = $file
}

$manifest = [ordered]@{
  version = 1
  voice   = [ordered]@{
    name    = "Piper TTS - $($v.model)"
    license = "Voice model MIT (rhasspy/piper-voices); training data $($v.data); engine Piper MIT"
    source  = "https://huggingface.co/rhasspy/piper-voices/tree/main/$($v.path)"
  }
  generatedWith = "Piper TTS 2023.11.14-2 (local, offline), length_scale $LengthScale, sentence_silence $SentenceSilence"
  lines   = $map
}
$path = Join-Path $out 'manifest.json'
[System.IO.File]::WriteAllText($path, ($manifest | ConvertTo-Json -Depth 4), [System.Text.UTF8Encoding]::new($false))
Write-Host "Wrote $($map.Count) narration files and $path"
