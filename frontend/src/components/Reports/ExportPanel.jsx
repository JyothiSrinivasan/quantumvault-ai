/**
 * Report preview and export. All files come from the backend's verified
 * export endpoints (the backend refuses altered content with HTTP 409).
 * The HTML preview is rendered in a fully sandboxed iframe (no scripts,
 * no same-origin access).
 */

import React, { useEffect, useRef, useState } from 'react'
import { Download, Eye, EyeOff, FileJson, FileText, FileType, Loader2 } from 'lucide-react'

import { reportsApi } from '../../api/reportsApi'
import { exportErrorMessage } from './reportModel.js'
import { Button, Card, Chip, ErrorNote } from '../SecurityLab/ui.jsx'

const FORMATS = [
  { id: 'json', label: 'JSON', icon: FileJson, mime: 'application/json' },
  { id: 'html', label: 'HTML', icon: FileText, mime: 'text/html' },
  { id: 'pdf', label: 'PDF', icon: FileType, mime: 'application/pdf' },
]

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ExportPanel({ reportId }) {
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [preview, setPreview] = useState({ status: 'closed', html: null })
  // Separate guards so a preview request never orphans a download (and vice versa).
  const downloadSeq = useRef(0)
  const previewSeq = useRef(0)

  // A different report invalidates pending downloads and the preview.
  useEffect(() => {
    downloadSeq.current += 1
    previewSeq.current += 1
    setBusy(null)
    setError(null)
    setPreview({ status: 'closed', html: null })
  }, [reportId])

  const download = async (format) => {
    if (!reportId || busy) return
    const mine = ++downloadSeq.current
    setBusy(format)
    setError(null)
    try {
      const blob = await reportsApi.exportBlob(reportId, format)
      if (mine !== downloadSeq.current) return
      // Filename from the validated report UUID only.
      saveBlob(blob, `quantumvault-report-${reportId.replace(/[^0-9a-f-]/gi, '')}.${format}`)
    } catch (err) {
      if (mine !== downloadSeq.current) return
      setError(exportErrorMessage(err?.status, format))
    } finally {
      if (mine === downloadSeq.current) setBusy(null)
    }
  }

  const togglePreview = async () => {
    if (preview.status !== 'closed') { previewSeq.current += 1; setPreview({ status: 'closed', html: null }); return }
    const mine = ++previewSeq.current
    setPreview({ status: 'loading', html: null })
    setError(null)
    try {
      const html = await reportsApi.exportHtmlText(reportId)
      if (mine !== previewSeq.current) return
      setPreview({ status: 'open', html: String(html) })
    } catch (err) {
      if (mine !== previewSeq.current) return
      setPreview({ status: 'closed', html: null })
      setError(exportErrorMessage(err?.status, 'html'))
    }
  }

  return (
    <Card title="Preview and export" icon={<Download size={18} className="text-cyan-qv" />}
      badge={<Chip tone="ok">Backend-verified exports</Chip>}>
      <p className="text-xs text-gray-300 mb-3">
        JSON, HTML and PDF are rendered by the backend from the same stored canonical report after
        re-verifying its SHA-256 hash.
      </p>
      <div className="flex flex-wrap gap-2">
        {FORMATS.map((f) => {
          const Icon = f.icon
          return (
            <Button key={f.id} variant="cyan" disabled={!reportId || Boolean(busy)} onClick={() => download(f.id)}
              label={`Download the ${f.label} report`}>
              {busy === f.id ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />} {f.label}
            </Button>
          )
        })}
        <Button onClick={togglePreview} disabled={!reportId || preview.status === 'loading'}
          label={preview.status === 'open' ? 'Close the HTML preview' : 'Preview the HTML report'}>
          {preview.status === 'loading' ? <Loader2 size={14} className="animate-spin" />
            : preview.status === 'open' ? <EyeOff size={14} /> : <Eye size={14} />}
          {preview.status === 'open' ? 'Close preview' : 'Preview HTML'}
        </Button>
      </div>
      {error && <div className="mt-3"><ErrorNote title={error} /></div>}
      {preview.status === 'open' && (
        <div className="mt-4 qvr-in">
          <iframe title="HTML report preview" sandbox="" srcDoc={preview.html} className="qvr-preview" referrerPolicy="no-referrer" />
          <p className="text-[11px] text-gray-500 mt-1">Sandboxed preview: scripts, forms and same-origin access are disabled.</p>
        </div>
      )}
    </Card>
  )
}
