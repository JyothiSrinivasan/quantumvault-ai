/**
 * QuantumVault AI — cinematic shell (Step 33A).
 *
 * The full-width chapter stage (accepted artwork at 16:9 with slow
 * camera-like drift, the chapter's existing card motion layer, atmospheric
 * motes and localized glow), the caption bar with sound descriptions, and
 * the control deck: scene playback (shared StepControls), chapter
 * navigation, skip, captions, mute, volume, audio status and "Resume
 * cinematic audio". The deck lives inside the fullscreen element, so the
 * audio controls are never hidden in fullscreen or on small screens.
 * Step 33B: captions follow the narration line being spoken (written form,
 * never the phonetic form), a narration on/off toggle, and an honest
 * narration status (bundled voice, browser voice, captions only, blocked,
 * muted, off) with "Resume narration" when the browser blocked the voice.
 */

import React from 'react'
import { Captions, CaptionsOff, ChevronLeft, ChevronRight, FastForward, Mic, MicOff, Volume2, VolumeX } from 'lucide-react'

import ArtImage, { useAssetManifest } from '../components/Dashboard/ArtImage.jsx'
import CardMotion from '../components/Dashboard/CardMotion.jsx'
import { StepControls } from '../components/SecurityLab/ui.jsx'
import { CHAPTERS } from './chapters.js'
import { gateState, provenanceLabel } from './narrativeModel.js'
import { narrationStatusView } from './narration/narrationStatus.js'

const AUDIO_STATUS = {
  idle: { label: 'Audio stopped', tone: 'neutral' },
  starting: { label: 'Starting audio…', tone: 'neutral' },
  running: { label: 'Cinematic audio playing', tone: 'ok' },
  suspended: { label: 'Audio paused', tone: 'neutral' },
  blocked: { label: 'Audio blocked by the browser', tone: 'warn' },
  unavailable: { label: 'Audio unavailable in this browser', tone: 'warn' },
}

export function audioStatusView(status, prefs) {
  if (prefs?.muted) return { label: 'Muted (your choice)', tone: 'neutral', needsResume: false }
  const s = AUDIO_STATUS[status] || AUDIO_STATUS.idle
  return { ...s, needsResume: status === 'blocked' || status === 'idle' }
}


const STRAND_A = 'M8 60 C 36 44, 56 76, 80 60 S 124 44, 152 60'
const STRAND_B = 'M8 60 C 36 76, 56 44, 80 60 S 124 76, 152 60'

/**
 * Chapters 4–6 stage overlay (finalChapterModel.stageOverlay): slow,
 * conceptual SVG motion driven only by recorded state. Green is used only
 * for a verified migration (and, for the seal, a verified report).
 */
function StageOverlay({ overlay, active }) {
  if (!overlay) return null
  const { kind, state, label } = overlay
  return (
    <div className={`qvc3-overlay is-${kind} is-${state} ${active ? 'is-live' : ''}`} data-overlay={`${kind}:${state}`}>
      <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {kind === 'fusion' && (
          <g className="qvc3-strands">
            <path d={STRAND_A} className="qvc3-strand is-cyan" />
            <path d={STRAND_B} className="qvc3-strand is-violet" />
            <circle cx="80" cy="60" r="5" className="qvc3-core" />
          </g>
        )}
        {kind === 'authorize' && (
          <g className="qvc3-authorize" transform="translate(80 58)">
            <circle r="16" className="qvc3-ring" />
            <circle r="11" className="qvc3-ring is-inner" />
            {state === 'rejected'
              ? <path d="M-6 -6 L6 6 M6 -6 L-6 6" className="qvc3-mark is-red" />
              : <path d="M-7 1 a4 4 0 1 1 8 0 a4 4 0 1 1 -8 0 M1 1 H9 M6 1 V5" className="qvc3-mark" />}
          </g>
        )}
        {kind === 'strands' && (
          <g className="qvc3-strands">
            {state === 'verified' && (
              <>
                <path d={STRAND_A} className="qvc3-strand is-cyan" />
                <path d={STRAND_B} className="qvc3-strand is-violet" />
                <path d="M80 60 H152" className="qvc3-strand is-joined" />
              </>
            )}
            {state === 'failed' && (
              <>
                <path d="M8 54 C 36 44, 56 64, 76 56" className="qvc3-strand is-cyan" />
                <path d="M8 66 C 36 76, 56 56, 76 64" className="qvc3-strand is-violet" />
                <path d="M84 44 V76" className="qvc3-barrier" />
              </>
            )}
            {state === 'rolledBack' && (
              <>
                <path d="M8 60 C 40 50, 70 50, 96 60 C 70 72, 40 72, 12 64" className="qvc3-strand is-cyan" />
                <path d="M104 44 V76" className="qvc3-barrier" />
              </>
            )}
            {(state === 'pending' || state === 'rejected') && (
              <>
                <path d="M8 50 C 40 44, 70 52, 100 48" className="qvc3-strand is-cyan is-dim" />
                <path d="M8 70 C 40 76, 70 68, 100 72" className="qvc3-strand is-violet is-dim" />
              </>
            )}
          </g>
        )}
        {kind === 'seal' && (
          <g className="qvc3-seal" transform="translate(80 52)">
            <circle r="22" className="qvc3-ring is-gold" />
            <circle r="16" className="qvc3-ring is-gold is-inner" />
            <circle r="9" className={`qvc3-core ${state === 'verified' ? 'is-green' : ''}`} />
            {state === 'verified' && <path d="M-4.5 0 L-1 3.5 L5 -3.5" className="qvc3-mark is-green" />}
          </g>
        )}
      </svg>
      <span className="qvc3-overlay-label">{label}</span>
    </div>
  )
}

function ChapterArt({ chapter, active, reducedMotion, overlay }) {
  const manifest = useAssetManifest()
  return (
    <div className={`qvc3-art ${active && !reducedMotion ? 'is-moving' : ''}`} key={chapter.id}>
      <ArtImage manifest={manifest} id={chapter.art.slot} sizes="(min-width: 1320px) 1280px, 100vw" className="qvd-art-fill" eager
        imgStyle={{ objectPosition: chapter.art.position }} fallback={<div className="qvc3-art-fallback" />} />
      {chapter.motion && (
        <span className={`qvc3-motion ${active ? 'qvd-motion-on' : ''}`} style={{ color: chapter.theme[0] }}><CardMotion moduleId={chapter.motion} /></span>
      )}
      <span className="qvc3-glow" style={{ '--qvc3-a': chapter.theme[0], '--qvc3-b': chapter.theme[1] }} />
      <span className="qvc3-motes" />
      <StageOverlay overlay={overlay} active={active && !reducedMotion} />
    </div>
  )
}

export default function CinematicShell({
  chapterIndex, scene, sceneIndex, playback, actions, reducedMotion, active, prefs, audioStatus, evidence,
  onChapter, onSkip, onCaptions, onMute, onVolume, onResumeAudio, lastCaption,
  line = null, narration = { status: 'off', source: 'none' }, narrationEnabled = true, onNarration = () => {}, overlay = null,
}) {
  const chapter = CHAPTERS[chapterIndex]
  const audio = audioStatusView(audioStatus, prefs)
  const voice = narrationStatusView(narration, narrationEnabled)
  const gate = gateState(scene, evidence)
  // Captions show the written line (never the phonetic "say" form) while narration runs.
  const captionText = line?.text || scene?.caption

  return (
    <div className="qvc3-shell" style={{ '--qvc3-a': chapter.theme[0], '--qvc3-b': chapter.theme[1] }}>
      <div className="qvc3-stage" aria-label={`Chapter ${chapter.number}: ${chapter.title}. Scene: ${scene?.title}.${overlay ? ` ${overlay.label}.` : ''}`} role="img">
        {/* Alive while playing or after the chapter's scenes finish; still only when paused or offscreen. */}
        <ChapterArt chapter={chapter} active={active && (playback.playing || playback.finished)} reducedMotion={reducedMotion} overlay={overlay} />
        <div className="qvc3-title">
          <p>Chapter {chapter.number} of {CHAPTERS.length}</p>
          <h2>{chapter.title}</h2>
        </div>
        <span className="qvc3-provenance">{provenanceLabel(scene?.provenance)}</span>
      </div>

      {(audio.needsResume || voice.blocked) && (
        <button type="button" className="qvc3-resume" onClick={onResumeAudio}>
          <Volume2 size={18} aria-hidden="true" /> {audio.needsResume ? 'Resume cinematic audio' : 'Resume narration'}
        </button>
      )}

      {prefs.captions && scene && (
        <div className="qvc3-captions" aria-live="polite">
          <p className="qvc3-caption-text">{captionText}</p>
          {(lastCaption || scene.sound) && <p className="qvc3-sound">{lastCaption || scene.sound}</p>}
        </div>
      )}

      <div className="qvc3-deck">
        <div className="qvc3-row">
          <StepControls count={chapter.scenes.length} state={playback} actions={actions} reducedMotion={reducedMotion}
            titles={chapter.scenes.map((s) => s.title)} />
        </div>
        <div className="qvc3-row qvc3-row-split">
          <div className="qvc3-group" role="group" aria-label="Chapters">
            <button type="button" className="qvc3-btn" onClick={() => onChapter(chapterIndex - 1)} disabled={chapterIndex === 0} aria-label="Previous chapter">
              <ChevronLeft size={15} aria-hidden="true" /> Chapter
            </button>
            {CHAPTERS.map((c, i) => (
              <button key={c.id} type="button" className={`qvc3-chip ${i === chapterIndex ? 'is-current' : ''}`}
                aria-current={i === chapterIndex ? 'true' : undefined} onClick={() => onChapter(i)}
                aria-label={`Chapter ${c.number}: ${c.title}`} style={{ '--qvc3-a': c.theme[0] }}>
                {c.number}
              </button>
            ))}
            <button type="button" className="qvc3-btn" onClick={() => onChapter(chapterIndex + 1)} disabled={chapterIndex === CHAPTERS.length - 1} aria-label="Next chapter">
              Chapter <ChevronRight size={15} aria-hidden="true" />
            </button>
            <button type="button" className="qvc3-btn" onClick={onSkip} aria-label="Skip the narrative animation of this chapter">
              <FastForward size={15} aria-hidden="true" /> Skip
            </button>
          </div>
          <div className="qvc3-group" role="group" aria-label="Audio and captions">
            <span className={`qvc3-audio qvc3-tone-${audio.tone}`} role="status">
              <span className={`qvc3-eq ${audioStatus === 'running' && !prefs.muted ? 'is-on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
              {audio.label}
            </span>
            <button type="button" className="qvc3-btn" onClick={() => onMute(!prefs.muted)} aria-pressed={prefs.muted}
              aria-label={prefs.muted ? 'Unmute cinematic audio' : 'Mute cinematic audio'}>
              {prefs.muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              {prefs.muted ? 'Unmute' : 'Mute'}
            </button>
            <label className="qvc3-volume">
              <span className="sr-only">Volume</span>
              <input type="range" min="0" max="100" step="1" value={Math.round(prefs.volume * 100)}
                onChange={(e) => onVolume(Number(e.target.value) / 100)} aria-label="Cinematic audio volume"
                aria-valuetext={`${Math.round(prefs.volume * 100)} percent`} />
            </label>
            <button type="button" className="qvc3-btn" onClick={() => onCaptions(!prefs.captions)} aria-pressed={prefs.captions}
              aria-label={prefs.captions ? 'Hide captions' : 'Show captions'}>
              {prefs.captions ? <Captions size={15} aria-hidden="true" /> : <CaptionsOff size={15} aria-hidden="true" />}
              Captions
            </button>
            <button type="button" className="qvc3-btn" onClick={() => onNarration(!narrationEnabled)} aria-pressed={narrationEnabled}
              aria-label={narrationEnabled ? 'Turn narration off' : 'Turn narration on'}>
              {narrationEnabled ? <Mic size={15} aria-hidden="true" /> : <MicOff size={15} aria-hidden="true" />}
              Narration
            </button>
            <span className={`qvc3-audio qvc3-tone-${voice.tone}`} role="status">{voice.label}</span>
          </div>
        </div>
        {scene?.gate && (
          <p className={`qvc3-gate is-${gate}`}>
            {gate === 'satisfied' ? 'Recorded backend evidence exists for this scene.'
              : gate === 'unavailable' ? 'The backend could not be reached; nothing is shown as recorded.'
                : 'Not executed yet. Narration and skipping never record evidence, approvals or verification.'}
          </p>
        )}
        <p className="qvc3-scene-meta">Scene {sceneIndex + 1} / {chapter.scenes.length} · {scene?.title}</p>
      </div>
    </div>
  )
}
