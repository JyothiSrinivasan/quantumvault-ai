# Step 32 — Visual asset specification

The dashboard is built in layers. Real-time 3D and animated SVG provide the
foreground motion. Optional painted raster artwork provides cinematic depth
behind it. No image generator is available inside this project, so this
document specifies every raster asset for external production. Until a file
is installed, its slot shows a procedural fallback (a live 3D scene, CSS
atmosphere or a detailed SVG scene). The page never requests a missing file.

Source of truth for slot ids, sizes and budgets in code:
`frontend/src/components/Dashboard/assets.js` (tested by
`tests/dashboard/visuals.test.js`).

## Art direction (all assets)

- **Look:** premium, cinematic, physically lit sci-fi product art. Think of
  a dark machined-metal vault laboratory, volumetric haze, restrained
  emissive accents, film-like contrast and fine detail. The result should
  look like a hero still from a cybersecurity product film, not a
  dashboard screenshot.
- **Palette:** deep navy base #090D1B. Cyan #00D9FF stands for classical
  cryptography and violet #A855F7 for post-quantum. Use their blend
  (#7C8CFF) for hybrid. Accents: green #22C55E (defence), amber #F59E0B
  (human decision / governance), red #EF4444 only for failure.
  Emissive light should cover about 10% of the frame or less. Avoid neon
  saturation and bloom halos.
- **Lighting:** one soft key light from above, coloured rim lights
  (cyan on the left, violet on the right), atmospheric depth haze, and
  realistic falloff and reflections on metal.
- **Originality:** commission or generate originals only. No stock photos,
  no recognisable brands, logos, real products, real people or faces.
- **Scientific accuracy:**
  - No text, numbers, equations, code, binary strings or fake UI
    readouts anywhere in the image.
  - Avoid clichés that misstate the science: a quantum computer "breaking
    a padlock", qubits drawn as atoms, "hacker in a hoodie".
  - The Quantum Ghost is a hypothetical future adversary. Show it as an
    atmospheric presence, never as a successful decryption.
- **Text safety:** keep the zones marked below dark and low in detail so
  overlaid HTML text keeps a contrast ratio of at least 4.5:1.

## Delivery format

- **Formats:** each slot needs AVIF (quality about 45–55, 4:2:0) plus WebP
  (quality about 70–78). JPEG is optional and only used as a fallback.
- **Colour:** 8-bit sRGB, no embedded profile other than sRGB, no alpha.
- **File names:** `<slot-id>-<width>.<ext>`, lowercase, for example
  `module-tls-lab-1200.avif`. Put the files in
  `frontend/public/assets/dashboard/`.
- **Installing:** add one entry per slot to `manifest.json` in that folder.
  Only list files that exist; a test checks this.

```json
{
  "version": 1,
  "assets": {
    "module-tls-lab": {
      "avif": [{ "w": 600, "file": "module-tls-lab-600.avif" }, { "w": 1200, "file": "module-tls-lab-1200.avif" }],
      "webp": [{ "w": 600, "file": "module-tls-lab-600.webp" }, { "w": 1200, "file": "module-tls-lab-1200.webp" }]
    }
  }
}
```

## Slots

### Hero

| Slot | Size (variants) | Max size (AVIF / WebP) | Use |
|---|---|---|---|
| `hero-backdrop` | 2560×1440 (1280, 2560) | 320 / 450 KB | Painted hall behind the live 3D vault |
| `hero-poster` | 2560×1440 (1280, 2560) | 300 / 420 KB | Complete still, shown when 3D is off (reduced motion, data saver, low power, no WebGL, context loss) and while 3D loads |

**`hero-backdrop`** shows a vast dark vault hall seen from its entrance:
architectural ribs and galleries recede into blue-violet haze, with a faint
distant lattice of lights high up.
- The **right-centre and lower 45%** must stay dark and uncluttered. The
  live 3D door, floor and particles are composited there.
- The **left third** must be the darkest region, for the headline.
- The horizon sits at 58% of the height.
- No vault door in this image: the 3D scene provides it.

**`hero-poster`** shows the whole chamber in one still:
- A circular machined vault door right of centre (door centre at about
  66% width, 50% height). It has an engraved dial ring, bolts and a glass
  core holding a swirling cyan and violet heart.
- A cyan conduit enters from the left floor and a violet conduit from the
  right floor. Both spiral into the core, and a braided cyan and violet
  helix rises above it.
- A reflective floor with faint concentric inlays.
- A faint hooded figure made of violet particles in the haze behind and
  to the right, about 15% opacity, with its robe dissolving into drifting
  particles.
- The left third is dark for text.

### Module key art (10 slots)

| Property | Value |
|---|---|
| Size | 1200×750 (16:10); variants 600 and 1200 |
| Max size | 90 KB AVIF / 130 KB WebP per 1200 px file |
| Safe zones | Top-left 120×120 px stays dark (an emblem badge sits there). The bottom 25% fades into navy #0b1022 (text sits below) |
| Look | One clear hero object per module, shallow depth of field, the domain colour as rim light |

| Slot | Domain colour | Brief |
|---|---|---|
| `module-crypto-lab` | cyan | Machined key cylinder resting in a lattice cradle; cyan rim light; dark workbench. |
| `module-benchmarks` | cyan | Precision instrument bay: rows of timing gauges and a calibrated waveform trace on glass. |
| `module-tls-lab` | cyan | Two server towers joined by a sealed light conduit through a certificate gate. |
| `module-agents` | violet | Four distinct analyst stations around a central evidence table, figures abstracted, no faces. |
| `module-hndl` | violet | Hooded particle figure siphoning sealed data capsules into an archive vault, far in the haze. The capsules stay sealed. |
| `module-network` | green | Glass topology sculpture of nodes and links suspended over a dark plinth. |
| `module-security-lab` | green | Containment bench with a sealed specimen chamber and a single flipped bit glowing amber. |
| `module-monitor` | green | Circular surveillance console with a radar sweep over guardrail checkpoints. |
| `module-migration` | amber | A corridor of six gates leading from a cyan classical hall to a violet-cyan hybrid hall. |
| `module-reports` | amber | Stacked evidence dossiers sealed with a hash-chain ribbon under a reading lamp. |

### Section backdrops

| Slot | Size (variants) | Max size (AVIF / WebP) | Brief |
|---|---|---|---|
| `section-agents` | 2400×900 (1200, 2400) | 160 / 240 KB | Low-contrast command-room panorama; evidence light paths converge on a single amber approval gate at the right. |
| `section-journey` | 2400×900 (1200, 2400) | 160 / 240 KB | Long horizontal passage of six gates; cool classical light at the left becoming hybrid violet-cyan at the right. |

Both sit under text and cards. Keep average luminance below about 12% and
keep detail soft. The page adds its own top and bottom fades.

## Installed package (Step 32 final integration)

The owner installed all 14 slots (56 files), produced externally with
ChatGPT image generation. `tests/dashboard/visuals.test.js` checks:
- every slot, width and file name in the manifest;
- each file's real dimensions (WebP and AVIF headers) against its slot's
  aspect ratio;
- each file against its byte budget.

Checked by eye (1280 / 1200 / 600 px WebP):

| Slot | Observation |
|---|---|
| hero-backdrop | 1280×720, 39 KB. Hall with columns, ceiling ring and a floor circle at about (68%, 83%). Left third dark. A hanging banner carries illegible pseudo-glyphs (about 43%, 35%). |
| hero-poster | 1280×720, 93 KB. Door centre at about (69%, 48%); door height about 58% of the image height (used as `DOOR_ANCHOR` in `hero/layout.js`). Ghost at the right edge. Faint pseudo-glyphs on the floor ring. |
| module-benchmarks, -network, -security-lab, -monitor, -migration, -reports | Correct subjects, 600×375, 20–30 KB. Migration shows seven gates, not six (decorative; acceptable, or regenerate). |
| module-crypto-lab, -tls-lab, -agents, -hndl | Subjects present (key in a lattice cradle, TLS towers with a shield gate, agent stations around an evidence core, particle ghost with data capsules). The per-file pairing must be confirmed in the browser, because these were read together. |
| section-agents, section-journey | 1200×450, 25–33 KB, already low-key; the page fades only the edges. |

Composition: with `hero-backdrop` installed, the 3D scene renders only the
foreground (door, conduits, ghost, dust, contact shadow, floor glow) and
the artwork supplies the architecture. Image crop and camera share one
layout, so the live door stands on the painted floor circle.

Text in artwork: the pseudo-glyphs are illegible and do not state any
claim. Regenerating those two areas would fully meet the "no text" rule.

## Laboratory entrances (Step 32B)

Laboratory entrances reuse the module key art. Each artwork is framed by
its measured subject box (`labTheme.ENTRANCE_ART`; % of the image), in an
uncropped 16:10 panel at most 880 px wide. HNDL keeps its dedicated
composition.

| Lab | Main subject (x %, y %) |
|---|---|
| Cryptography | key ring in its lattice cradle, side jars: 16–96, 1–75 |
| Benchmarks | gauges (left edge) and the cube cylinder: 3–98, 0–64 |
| TLS & PKI | server towers, shield gate, key cube, certificate: 9–98, 8–82 |
| AI Investigation | neural core and four evidence stations: 26–90, 10–78 |
| HNDL | hooded ghost: 38–77, 12–80 |
| Network | main globe and satellite nodes: 20–98, 7–67 |
| Security Experiments | specimen chamber, side jars: 12–98, 0–76 |
| AI Security Monitor | radar dome, guardrail pillars, consoles: 9–99, 4–74 |
| Migration | seven-gate corridor: 4–98, 16–72 |
| Reports | dossiers, archive tower, lamp: 8–94, 0–72 |

For full sharpness on 2× displays, the entrance panel needs 1800–2400 px
variants of the same artwork. Only 600 and 1200 px are installed.

## Total budget

With every slot installed, the dashboard downloads at most about 1.3 MB of
images at desktop sizes. Module art loads lazily (`loading="lazy"`), and the
hero images load eagerly with high priority. Phones get the 600 px and
1280 px variants through `srcset` / `sizes`.

## Accessibility

All artwork is decorative (`alt=""`); the adjacent text carries the meaning.
The hero container has one descriptive label. With reduced motion, the
still poster is shown and nothing animates.
