import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { ensureGuestSession } from '../api/index'
import { NOTICE_DISMISS_KEY, deploymentNotice } from '../api/deploymentNotice'

// Step 35A: small, dismissible public-deployment disclosure. Renders
// nothing locally (the backend reports no public deployment there).
export default function DeploymentNotice() {
  const { pathname } = useLocation()
  const [session, setSession] = useState(null)
  const [dismissed, setDismissed] = useState(() => {
    try { return window.sessionStorage.getItem(NOTICE_DISMISS_KEY) === '1' } catch { return false }
  })

  useEffect(() => {
    let active = true
    ensureGuestSession().then(data => { if (active) setSession(data) })
    return () => { active = false }
  }, [])

  const notice = dismissed ? null : deploymentNotice(session, pathname)
  if (!notice) return null

  const dismiss = () => {
    setDismissed(true)
    try { window.sessionStorage.setItem(NOTICE_DISMISS_KEY, '1') } catch { /* storage unavailable */ }
  }

  return (
    <aside
      role="note"
      aria-label={notice.title}
      className="fixed bottom-3 left-3 z-40 max-w-sm rounded-lg border border-cyan-400/30 bg-[#0A0E1A]/95 p-3 text-xs leading-relaxed text-gray-300 shadow-lg"
    >
      <div className="mb-1 flex items-center justify-between gap-3">
        <strong className="text-cyan-300">{notice.title}</strong>
        <button
          type="button"
          onClick={dismiss}
          className="rounded px-2 py-0.5 text-gray-400 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          aria-label="Dismiss this notice"
        >
          ×
        </button>
      </div>
      {notice.lines.map(line => <p key={line} className="mt-1">{line}</p>)}
    </aside>
  )
}
