/**
 * QuantumVault AI — honest narration indicator (pure; Step 33B).
 * Says which source is speaking, or why nothing is. Never claims a voice
 * plays when the narrator reports captions only, blocked, muted or off.
 */

const SOURCE = { bundled: 'bundled voice', browser: 'browser voice', none: 'captions only' }

export function narrationStatusView(narration, enabled) {
  const status = narration?.status || 'idle'
  if (!enabled || status === 'off') return { label: 'Narration: off', tone: 'neutral', blocked: false }
  if (status === 'blocked') return { label: 'Narration: blocked by the browser (captions continue)', tone: 'warn', blocked: true }
  if (status === 'muted') return { label: 'Narration: muted (captions continue)', tone: 'neutral', blocked: false }
  if (status === 'paused') return { label: 'Narration: paused', tone: 'neutral', blocked: false }
  if (status === 'preparing') return { label: 'Narration: starting (background fading out)', tone: 'neutral', blocked: false }
  if (status === 'captions') return { label: 'Narration: captions only (no voice available)', tone: 'warn', blocked: false }
  if (status === 'speaking') {
    const name = typeof narration.voiceName === 'string' && narration.voiceName ? ` (${narration.voiceName})` : ''
    return { label: `Narration: ${SOURCE[narration.source] || 'captions only'}${narration.source === 'none' ? '' : name}`, tone: 'ok', blocked: false }
  }
  return { label: 'Narration: ready', tone: 'neutral', blocked: false }
}
