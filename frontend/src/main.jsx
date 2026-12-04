import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import './index.css'

import { ensureGuestSession } from './api/index'
import ScrollManager from './navigation/ScrollManager.jsx'
import DeploymentNotice from './components/DeploymentNotice.jsx'
import { CinematicAudioProvider } from './experience/audio/CinematicAudioProvider.jsx'

import DashboardPage from './pages/DashboardPage'
import CryptoLabPage from './pages/CryptoLabPage'
import MigrationPage from './pages/MigrationPage'
import AgentsPage from './pages/AgentsPage'
import NotFoundPage from './pages/NotFoundPage'

// Route-level code splitting. Pages that bring in a large library are loaded
// on demand so the initial bundle stays small:
//   - Benchmark, TLS Lab and Security Monitor use Recharts;
//   - the Network Visualizer uses Three.js and React Three Fiber.
const BenchmarkPage = lazy(() => import('./pages/BenchmarkPage'))
const TLSLabPage = lazy(() => import('./pages/TLSLabPage'))
const SecurityMonitorPage = lazy(() => import('./pages/SecurityMonitorPage'))
const NetworkVisualizerPage = lazy(
  () => import('./pages/NetworkVisualizerPage')
)
// Step 30B laboratories (the HNDL page also lazy-loads its own 3D scene).
const SecurityLabPage = lazy(() => import('./pages/SecurityLabPage'))
const HndlPage = lazy(() => import('./pages/HndlPage'))
// Step 31B Reports & Evidence Centre.
const ReportsPage = lazy(() => import('./pages/ReportsPage'))
// Step 33 Frankenstein experience (audio is started by the homepage click,
// in the shared provider below, before this chunk loads).
const ExperiencePage = lazy(() => import('./pages/ExperiencePage'))

function RouteFallback() {
  return (
    <div
      className="min-h-screen bg-navy flex items-center justify-center text-gray-300 text-sm"
      role="status"
    >
      Loading…
    </div>
  )
}

const queryClient = new QueryClient()

// Step 34B.1: establish the transparent guest session (no login, non-blocking).
ensureGuestSession()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {/* One route-aware scroll policy for every page (eager and lazy). */}
        <ScrollManager />
        {/* Step 35A: public-deployment disclosure (renders nothing locally). */}
        <DeploymentNotice />
        {/* One shared cinematic audio engine that survives route changes. */}
        <CinematicAudioProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>

            <Route path="/" element={<DashboardPage />} />

            <Route path="/crypto-lab" element={<CryptoLabPage />} />

            <Route path="/benchmarks" element={<BenchmarkPage />} />

            <Route path="/tls-lab" element={<TLSLabPage />} />

            <Route path="/migration" element={<MigrationPage />} />

            <Route path="/agents" element={<AgentsPage />} />

            <Route path="/monitor" element={<SecurityMonitorPage />} />

            <Route path="/network" element={<NetworkVisualizerPage />} />

            <Route path="/security-lab" element={<SecurityLabPage />} />

            <Route path="/hndl" element={<HndlPage />} />

            <Route path="/reports" element={<ReportsPage />} />

            <Route path="/experience" element={<ExperiencePage />} />

            <Route path="*" element={<NotFoundPage />} />

          </Routes>
        </Suspense>
        </CinematicAudioProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
)
