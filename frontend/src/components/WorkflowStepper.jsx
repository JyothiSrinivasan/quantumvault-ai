import React from 'react'
import {
  Search,
  Brain,
  FileSearch,
  ShieldCheck,
  Fingerprint,
  FileText,
  Check,
} from 'lucide-react'

export const WORKFLOW_PHASES = [
  {
    id: 'DISCOVER',
    title: 'Discover',
    subtitle: 'Inspect TLS',
    icon: Search,
  },
  {
    id: 'INVESTIGATE',
    title: 'Investigate',
    subtitle: 'AI analysis',
    icon: Brain,
  },
  {
    id: 'RECOMMEND',
    title: 'Recommend',
    subtitle: 'Migration plan',
    icon: FileSearch,
  },
  {
    id: 'APPROVE',
    title: 'Approve',
    subtitle: 'Human decision',
    icon: ShieldCheck,
  },
  {
    id: 'VERIFY',
    title: 'Verify',
    subtitle: 'TLS evidence',
    icon: Fingerprint,
  },
  {
    id: 'REPORT',
    title: 'Report',
    subtitle: 'Final outcome',
    icon: FileText,
  },
]

export default function WorkflowStepper({
  currentPhase,
  completed = false,
}) {
  const currentIndex = WORKFLOW_PHASES.findIndex(
    phase => phase.id === currentPhase
  )

  return (
    <div
      className="qvm-stepper"
      aria-label="Migration workflow progress"
    >
      {WORKFLOW_PHASES.map((phase, index) => {
        const Icon = phase.icon

        const isComplete =
          completed || index < currentIndex

        const isCurrent =
          !completed && index === currentIndex

        const state = isComplete
          ? 'complete'
          : isCurrent
          ? 'current'
          : 'pending'

        return (
          <div
            key={phase.id}
            className={`qvm-step ${state}`}
            aria-current={
              isCurrent ? 'step' : undefined
            }
          >
            <div className="qvm-step-icon">
              {isComplete
                ? <Check size={22} />
                : <Icon size={22} />
              }
            </div>

            <strong>{phase.title}</strong>

            <small>{phase.subtitle}</small>

            <span className="qvm-step-state">
              {isComplete
                ? 'COMPLETED'
                : isCurrent
                ? 'ACTIVE'
                : 'PENDING'}
            </span>
          </div>
        )
      })}
    </div>
  )
}