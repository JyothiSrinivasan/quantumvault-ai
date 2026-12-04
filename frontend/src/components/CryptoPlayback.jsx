/**
 * QuantumVault AI — Cryptography experiment playback (Step 32B).
 *
 * Same stages, wording and durations as before, now on the shared playback
 * reducer (Network Visualizer usePlayback + StepControls): pause, resume,
 * replay, step and 0.5×–2× speed; manual stepping with reduced motion.
 * The visual centrepiece is the cryptographic chamber, lit from the real
 * backend result. A result that did not verify is shown in its failed
 * state (failing checkpoints in red) instead of a verified animation.
 */

import React, { useEffect, useMemo, useRef } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'

import CryptoChamber from './CryptoLab/CryptoChamber.jsx'
import { checkpointStates, chamberView, cryptoEvidence, sequenceFor } from './CryptoLab/cryptoModel.js'
import { usePlayback } from './NetworkVisualizer/usePlayback.js'
import { StepControls } from './SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from './SecurityLab/hooks.js'
import Stage, { useAutoPause } from './LabShell/Stage.jsx'
import StatusBadge from './LabShell/StatusBadge.jsx'

function Playback({ algorithm, evidence, active, onComplete }) {
  const reducedMotion = usePrefersReducedMotion()
  const stages = sequenceFor(algorithm)
  const timeline = useMemo(() => stages.map((s) => ({ ...s })), [stages])
  const { state, progressRef, actions } = usePlayback(timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)

  const done = useRef(false)
  useEffect(() => {
    if (state.finished && !done.current) { done.current = true; onComplete?.() }
  }, [state.finished, onComplete])

  const idx = state.finished ? stages.length - 1 : state.stageIndex
  const view = chamberView(algorithm, idx, evidence)
  const current = stages[idx]

  return (
    <>
      <CryptoChamber view={view} evidence={evidence} progress={state.finished ? 1 : progress} algorithm={algorithm} />
      <div className="qvx-caption" aria-live="polite">
        <h3>Stage {idx + 1} / {stages.length} · {current.title}</h3>
        <p>{current.text}</p>
      </div>
      <div className="qvx-checks">
        {checkpointStates(evidence, view).map((c) => <StatusBadge key={c.id} kind={c.kind}>{c.label}</StatusBadge>)}
      </div>
      <div className="mt-3">
        <StepControls count={stages.length} state={state} actions={actions} reducedMotion={reducedMotion}
          titles={stages.map((s) => s.title)} />
      </div>
      {state.finished && (
        <p className="qv-finished"><CheckCircle2 size={18} /> Experiment playback completed</p>
      )}
    </>
  )
}

export default function CryptoPlayback({ algorithm, result, onComplete }) {
  const evidence = useMemo(() => cryptoEvidence(result, algorithm), [result, algorithm])

  return (
    <Stage title="Cryptographic chamber" kind="CONCEPTUAL" fullscreen
      note="Playback illustrates completed backend operations. Animation duration is not cryptographic execution time. No live network traffic is captured.">
      {({ active }) => (evidence.success ? (
        <Playback algorithm={algorithm} evidence={evidence} active={active} onComplete={onComplete} />
      ) : (
        <>
          <CryptoChamber view={chamberView(algorithm, sequenceFor(algorithm).length - 1, evidence)} evidence={evidence} algorithm={algorithm} />
          <div className="qv-error" role="alert">
            <AlertTriangle size={20} />
            Experiment verification failed. Review the actual backend evidence.
          </div>
          <div className="qvx-checks">
            {checkpointStates(evidence, chamberView(algorithm, sequenceFor(algorithm).length - 1, evidence))
              .map((c) => <StatusBadge key={c.id} kind={c.kind}>{c.label}</StatusBadge>)}
          </div>
        </>
      ))}
    </Stage>
  )
}
