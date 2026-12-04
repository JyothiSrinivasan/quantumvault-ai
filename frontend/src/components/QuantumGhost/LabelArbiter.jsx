/**
 * LabelArbiter: prevents 3D overlay labels from overlapping while the camera
 * moves (cinematic orbit, presets, user drag).
 *
 * Place <LabelArbiter> inside a <Canvas> and use <ArbitratedLabel> instead
 * of drei <Html> for labels that should take part. Each frame the arbiter
 * reads every label's on-screen rectangle and fades out labels that would
 * overlap a higher-priority label (labelLayout.resolveOverlaps). Without an
 * arbiter, <ArbitratedLabel> behaves like a plain <Html> label.
 */

import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'

import { resolveOverlaps } from './labelLayout.js'

const ArbiterContext = createContext(null)

export function LabelArbiter({ children }) {
  const entries = useRef(new Map())
  const previous = useRef(null)

  const api = useMemo(() => ({
    register(id, entry) {
      entries.current.set(id, entry)
      return () => entries.current.delete(id)
    },
  }), [])

  useFrame(() => {
    const items = []
    entries.current.forEach((entry, id) => {
      const el = entry.el.current
      if (!el || !el.isConnected) return
      const r = el.getBoundingClientRect()
      items.push({
        id,
        priority: entry.priority,
        rect: r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null,
      })
    })
    const visible = resolveOverlaps(items, { prevVisible: previous.current })
    entries.current.forEach((entry, id) => {
      const el = entry.el.current
      if (!el) return
      const hide = !visible.has(id)
      if (el.dataset.qvHidden !== String(hide)) {
        el.dataset.qvHidden = String(hide)
        el.style.opacity = hide ? '0' : '1'
      }
    })
    previous.current = visible
  })

  return <ArbiterContext.Provider value={api}>{children}</ArbiterContext.Provider>
}

export function ArbitratedLabel({ id, priority = 1, position, distanceFactor = 10, children }) {
  const ctx = useContext(ArbiterContext)
  const el = useRef(null)

  useEffect(() => (ctx ? ctx.register(id, { el, priority }) : undefined), [ctx, id, priority])

  return (
    <Html center position={position} distanceFactor={distanceFactor} zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}>
      <div ref={el} style={{ transition: 'opacity 180ms ease' }}>{children}</div>
    </Html>
  )
}
