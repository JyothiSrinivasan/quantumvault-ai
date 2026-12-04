// Step 35A: public-deployment disclosure (pure, testable).
//
// Shown only when the backend's guest session says this is the public
// deployment: evidence is kept in temporary storage and the agents use
// deterministic rules because no live model runs there. Never shown in
// local development. Hidden on the frozen cinematic route.

export const NOTICE_DISMISS_KEY = 'qv.deploymentNotice.dismissed'

const HIDDEN_ROUTES = ['/experience']

export function deploymentNotice(session, pathname = '/') {
  if (!session || typeof session !== 'object') return null
  if (HIDDEN_ROUTES.some(route => pathname === route || pathname.startsWith(`${route}/`))) return null

  const lines = []
  if (session.evidence_may_reset === true) {
    lines.push(
      'Public demo: your experiments, reports and evidence are private to this browser ' +
      'and are kept in temporary storage, so they may be reset when the server restarts. ' +
      'Download any report you want to keep.'
    )
  }
  if (session.live_model_enabled === false) {
    lines.push(
      'No live AI model runs on this server: the four agents use validated deterministic ' +
      'rules, labelled "Deterministic analysis — live model disabled on this deployment". ' +
      'Live local-LLM analysis is available when the lab runs locally with Ollama.'
    )
  }
  if (!lines.length) return null
  return { title: session.public_deployment === true ? 'About this public demo' : 'About this lab', lines }
}
