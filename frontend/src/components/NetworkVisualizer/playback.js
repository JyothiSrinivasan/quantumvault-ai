/**
 * QuantumVault AI — Network Visualizer playback state (pure logic).
 *
 * Playback of the conceptual animation is completely separate from running a
 * TLS experiment. Nothing in this module can start, repeat or influence a
 * backend experiment: "replay" only moves the animation back to its first
 * stage.
 *
 * `epoch` increases whenever the stage position is changed by anything other
 * than normal time passing, so the progress clock can reset itself.
 */

export const SPEEDS = Object.freeze([0.5, 1, 1.5, 2])

export const initialPlayback = Object.freeze({
  stageCount: 0,
  stageIndex: 0,
  playing: false,
  finished: false,
  speed: 1,
  epoch: 0,
})

const lastIndex = (state) => Math.max(0, state.stageCount - 1)

export function playbackReducer(state, action) {
  switch (action.type) {
    case 'SET_TIMELINE': {
      const stageCount = Math.max(0, Number(action.stageCount) || 0)
      return {
        ...state,
        stageCount,
        stageIndex: 0,
        finished: false,
        playing: Boolean(action.autoplay) && stageCount > 0,
        epoch: state.epoch + 1,
      }
    }

    case 'CLEAR':
      return { ...initialPlayback, speed: state.speed, epoch: state.epoch + 1 }

    case 'PLAY':
      if (state.stageCount === 0) return state
      if (state.finished) {
        return {
          ...state,
          stageIndex: 0,
          finished: false,
          playing: true,
          epoch: state.epoch + 1,
        }
      }
      return state.playing ? state : { ...state, playing: true }

    case 'PAUSE':
      return state.playing ? { ...state, playing: false } : state

    case 'REPLAY':
      if (state.stageCount === 0) return state
      return {
        ...state,
        stageIndex: 0,
        finished: false,
        playing: true,
        epoch: state.epoch + 1,
      }

    case 'NEXT':
      if (state.stageCount === 0) return state
      if (state.stageIndex >= lastIndex(state)) {
        return { ...state, playing: false, finished: true, epoch: state.epoch + 1 }
      }
      return {
        ...state,
        stageIndex: state.stageIndex + 1,
        finished: false,
        playing: false,
        epoch: state.epoch + 1,
      }

    case 'PREV':
      if (state.stageCount === 0) return state
      return {
        ...state,
        stageIndex: Math.max(0, state.stageIndex - 1),
        finished: false,
        playing: false,
        epoch: state.epoch + 1,
      }

    case 'GOTO': {
      if (state.stageCount === 0) return state
      const index = Math.min(
        Math.max(Math.floor(Number(action.index)) || 0, 0),
        lastIndex(state)
      )
      return {
        ...state,
        stageIndex: index,
        finished: false,
        playing: false,
        epoch: state.epoch + 1,
      }
    }

    case 'SET_SPEED':
      return SPEEDS.includes(action.speed) ? { ...state, speed: action.speed } : state

    case 'STAGE_DONE':
      if (!state.playing || state.stageCount === 0) return state
      if (state.stageIndex >= lastIndex(state)) {
        return { ...state, playing: false, finished: true, epoch: state.epoch + 1 }
      }
      return {
        ...state,
        stageIndex: state.stageIndex + 1,
        epoch: state.epoch + 1,
      }

    default:
      return state
  }
}

/**
 * Advance stage progress by dtSeconds at the given speed. The time step is
 * clamped so a long pause (for example a hidden tab) cannot skip a stage.
 */
export function advanceProgress(progress, dtSeconds, speed, durationSeconds) {
  const dt = Math.min(Math.max(Number(dtSeconds) || 0, 0), 0.1)
  if (!(durationSeconds > 0)) return { progress: 1, done: true }
  const next = progress + (dt * speed) / durationSeconds
  return next >= 1
    ? { progress: 1, done: true }
    : { progress: Math.max(next, 0), done: false }
}
