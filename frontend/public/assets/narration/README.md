# Bundled narration

The Frankenstein experience narrates Chapters 1–3. The narrator tries, per line:

1. **Bundled audio**: a file listed in `manifest.json` in this folder.
2. **Browser voice** (fallback): an on-device en-US or en-GB voice where one
   is installed. Cloud "online" voices are never used. Regional English
   voices are used only if nothing else exists.
3. **Captions only**: the caption advances on an estimated reading time.

The status in the control deck always shows which of these is in use, and
the name of the voice.

## Approved approach (owner acceptance, Step 33B)

The owner approved the current narration: the free, on-device browser voice
chosen by `pickVoice` (on-device en-US / en-GB first, deeper male voices
preferred, cloud voices never used), at rate 0.88 and pitch 0.9, with
0.9 s pauses between lines, the spoken-form pronunciation aids, synchronized
captions and the audio clarity policy. One narrator is used for all six
chapters; there is no voice-selection control.

**Device differences.** Browser voices are provided by the browser and the
operating system. Which voice is chosen, and how it sounds, can differ
between devices and browsers (for example Chrome and Edge on Windows,
Safari on macOS, Android). Identical reproduction on every device is not
claimed. The deck's status names the voice actually used; with no suitable
voice the experience falls back to captions only.

There is no `manifest.json`, so no bundled audio is used. Piper models were
not downloaded and no samples were generated. The material below is kept
for reference only, should bundled audio be wanted later.

## Voice options (reference only; not used)

All are free, run locally and offline with Piper TTS, and are male voices
suited to calm documentary narration. Licences are taken from each voice's
`MODEL_CARD` in [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices)
(repository licence MIT).

| Option | Voice | Accent | Training data licence | Works with the Windows Piper build 2023.11.14-2 |
| --- | --- | --- | --- | --- |
| A (recommended) | `en_US-norman-medium` | US English, male; about 15.5 h of LibriVox audiobook narration | Public domain | Yes |
| B | `en_US-john-medium` | US English, male; about 12.5 h of LibriVox audiobook narration | Public domain | Yes |
| C (British) | `en_GB-northern_english_male-medium` | British English (northern), male | CC BY-SA 4.0 (attribution and share-alike apply to the audio) | No: needs Piper 1.5+ (the `piper-tts` Python package, GPL-3.0), which needs a separate install |

Not proposed:
- `en_US-ryan-high` and `en_US-hfc_male-medium`: non-commercial (CC BY-NC-SA 4.0).
- `en_GB-alan-medium`: "All rights reserved".
- `en_US-ljspeech-high`: public domain, but a female voice, not the deep delivery requested.

Every voice can be heard first on the official sample page,
<https://rhasspy.github.io/piper-samples/> (choose English, then the
voice). Those samples read a Wikipedia paragraph, so they do not show the
slower pace used here.

## One-time setup (PowerShell, from the `frontend` folder)

Downloads go to `frontend\.tools\` (add `.tools/` to `.gitignore`; only the
generated audio belongs in the repository). Piper is about 21 MB; each
medium voice is about 60 MB.

```powershell
$tools = Join-Path (Get-Location) '.tools'
New-Item -ItemType Directory -Force (Join-Path $tools 'voices') | Out-Null
Invoke-WebRequest 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip' -OutFile (Join-Path $tools 'piper.zip')
Expand-Archive (Join-Path $tools 'piper.zip') -DestinationPath $tools -Force   # creates .tools\piper\piper.exe
foreach ($v in @(@('norman', 'en_US-norman-medium'), @('john', 'en_US-john-medium'))) {
  $base = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/$($v[0])/medium/$($v[1])"
  Invoke-WebRequest "$base.onnx" -OutFile (Join-Path $tools "voices\$($v[1]).onnx")
  Invoke-WebRequest "$base.onnx.json" -OutFile (Join-Path $tools "voices\$($v[1]).onnx.json")
}
```

## Listen to samples of our own narration

```powershell
powershell -ExecutionPolicy Bypass -File scripts\generate-narration.ps1 -Voice norman -Sample
powershell -ExecutionPolicy Bypass -File scripts\generate-narration.ps1 -Voice john -Sample
```

This writes `.tools\samples\norman.wav` and `.tools\samples\john.wav`: the
Chapter 1 opening and handshake lines, at the slower delivery
(`-LengthScale 1.12`, `-SentenceSilence 0.6`). Nothing is added to the site.
Both values can be adjusted on the command line.

## Generate the full narration (after a voice is approved)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\generate-narration.ps1 -Voice norman
```

The script reads every line from `src/experience/chapters.js`, using the
spoken form (`say`, e.g. "R S A", "X twenty-five five nineteen") where one
is given. It writes `c<chapter>-<scene>-<n>.wav` files and then
`manifest.json`:

```json
{
  "version": 1,
  "voice": { "name": "Piper TTS - en_US-norman-medium", "license": "...", "source": "..." },
  "generatedWith": "Piper TTS 2023.11.14-2 (local, offline), length_scale 1.12, sentence_silence 0.6",
  "lines": { "c1-descent-1": "c1-descent-1.wav" }
}
```

The narrator ignores a manifest without a version 1 header, a voice name
and a non-empty licence. It also drops any file name that is not a plain
relative `.mp3`, `.ogg`, `.wav` or `.m4a` path. Re-run the script whenever
the narration text in `chapters.js` changes.

## Timing

Scenes never cut off narration: if a scene's time runs out while its
narration is still playing, the scene waits and continues after the
narration (and the gentle return of the background) has finished.

## Static hosting

Files in `public/` are copied unchanged by `vite build`. The narrator
requests `${BASE_URL}assets/narration/`, so the files are also found when
the site is served from a sub-path.
