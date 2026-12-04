import { create } from 'zustand'

const initialState = {
  sessionId: null,
  currentPhase: null,
  configuration: null,
  configurationHash: null,

  actionItems: [],
  approvals: [],
  verificationResults: [],
  evidence: [],

  investigation: null,
  recommendation: null,
  report: null,

  busy: false,
  activeOperation: null,
  error: null,
}

export const useWorkflowStore = create((set) => ({

  ...initialState,

  setSession: (sessionId, phase) =>
    set({
      sessionId,
      currentPhase: phase,
    }),

  hydrateSession: (session) =>
    set((state) => ({

      ...(state.sessionId !== session.session_id
        ? initialState
        : {}),

      sessionId: session.session_id,
      currentPhase: session.current_phase,

      configuration: session.configuration ?? null,

      configurationHash:
        session.configuration_hash ?? null,

      approvals: session.approvals ?? [],
    })),

  setPhase: (phase) =>
    set({ currentPhase: phase }),

  setActionItems: (items) =>
    set({ actionItems: items }),

  addApproval: (approval) =>
    set((state) => ({
      approvals: [
        ...state.approvals.filter(
          item =>
            item.action_item_id !==
            approval.action_item_id
        ),
        approval,
      ],
    })),

  setVerificationResults: (results) =>
    set({ verificationResults: results }),

  setEvidence: (evidence) =>
    set({ evidence }),

  setInvestigation: (investigation) =>
    set({ investigation }),

  setRecommendation: (recommendation) =>
    set({ recommendation }),

  setReport: (report) =>
    set({ report }),

  startOperation: (operation) =>
    set({
      busy: true,
      activeOperation: operation,
      error: null,
    }),

  finishOperation: () =>
    set({
      busy: false,
      activeOperation: null,
    }),

  setError: (error) =>
    set({ error }),

  reset: () =>
    set({ ...initialState }),

}))