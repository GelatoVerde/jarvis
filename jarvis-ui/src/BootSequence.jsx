import { useState, useEffect, useRef } from 'react'
import './BootSequence.css'

/**
 * DRAMATIC cinematic boot:
 * Phase 0: Total darkness (0-0.5s)
 * Phase 1: Orb core emerges from deep below, slow dramatic rise (0.5-3s)
 * Phase 2: Orb arrives center, power surges, screen flickers (3-4.5s)
 * Phase 3: DETONATION — massive shockwave + blinding flash + streak (4.5-6s)
 * Phase 4: Smoke clears, rings EXPLODE outward one by one (6-9s)
 * Phase 5: System stabilized, overlay fades (9-10s)
 */
export default function BootSequence({ onComplete, onPhaseChange }) {
  const [phase, setPhase] = useState(0)
  const completedRef = useRef(false)

  useEffect(() => {
    document.body.setAttribute('data-boot-phase', String(phase))
    if (onPhaseChange) onPhaseChange(phase)
  }, [phase, onPhaseChange])

  useEffect(() => {
    return () => document.body.removeAttribute('data-boot-phase')
  }, [])

  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 500)      // slow rise begins
    const t2 = setTimeout(() => setPhase(2), 3000)     // arrives center, power building
    const t3 = setTimeout(() => setPhase(3), 4500)     // DETONATION
    const t4 = setTimeout(() => setPhase(4), 6000)     // rings explode out
    const t5 = setTimeout(() => setPhase(5), 9500)     // stabilized
    const t6 = setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true
        onComplete()
      }
    }, 10200)

    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t5); clearTimeout(t6) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={`boot-overlay boot-phase-${phase}`}>
      {/* Screen flicker before detonation */}
      {phase === 2 && <div className="boot-flicker" />}

      {/* DETONATION — massive flash + streak */}
      {phase >= 3 && (
        <>
          <div className="boot-ignition" />
          <div className="boot-ignition-secondary" />
          <div className="boot-streak" />
        </>
      )}

      {/* Status text */}
      {phase >= 4 && (
        <div className="boot-status-text">
          <span className="boot-label">J.A.R.V.I.S.</span>
          <span className="boot-sublabel">SYSTEMS ONLINE</span>
        </div>
      )}
    </div>
  )
}
