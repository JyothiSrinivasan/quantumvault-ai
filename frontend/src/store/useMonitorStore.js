import { create } from 'zustand'

export const useMonitorStore = create((set) => ({
  events: [],         // guardrail decision events
  agentTimelines: [], // per-agent execution timelines
  
  addEvent: (event) => set((s) => ({
    events: [event, ...s.events].slice(0, 100) // keep last 100 events
  })),
  addAgentTimeline: (timeline) => set((s) => ({
    agentTimelines: [timeline, ...s.agentTimelines].slice(0, 20)
  })),
  clearEvents: () => set({ events: [], agentTimelines: [] }),
}))
