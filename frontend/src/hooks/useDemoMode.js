/**
 * useDemoMode — returns pre-recorded data when VITE_DEMO_MODE=true.
 * When Demo Mode is active, every panel displays a "Demo — Pre-recorded Results" banner.
 * Pre-recorded data must come from actual experiments (not fabricated).
 */
export function useDemoMode() {
  return import.meta.env.VITE_DEMO_MODE === 'true'
}

export async function getDemoData(dataKey) {
  try {
    const module = await import(`../demo/${dataKey}.json`)
    return module.default
  } catch {
    return null
  }
}
