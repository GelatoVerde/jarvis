import { useMemo, useRef, useState, useEffect } from 'react'

const CX = 300, CY = 300

function Ticks({ r, count, tickLen, strokeWidth, color, majorEvery = 0 }) {
  return useMemo(() => Array.from({ length: count }, (_, i) => {
    const a   = (i / count) * 2 * Math.PI - Math.PI / 2
    const maj = majorEvery && i % majorEvery === 0
    const len = maj ? tickLen * 2.2 : tickLen
    const sw  = maj ? strokeWidth * 2 : strokeWidth
    const op  = maj ? 0.9 : 0.28
    const x1 = CX + r * Math.cos(a), y1 = CY + r * Math.sin(a)
    const x2 = CX + (r - len) * Math.cos(a), y2 = CY + (r - len) * Math.sin(a)
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={sw} opacity={op} />
  }), [r, count, tickLen, strokeWidth, color, majorEvery])
}

function DegreeLabels({ r, step = 30 }) {
  return useMemo(() => {
    const out = []
    for (let deg = 0; deg < 360; deg += step) {
      const a = (deg / 360) * 2 * Math.PI - Math.PI / 2
      out.push(
        <text key={deg} x={CX + r * Math.cos(a)} y={CY + r * Math.sin(a)}
          textAnchor="middle" dominantBaseline="middle"
          fontSize="6.5" fill="#00d4ff" opacity="0.55" letterSpacing="0.5"
          fontFamily="'Courier New',monospace">
          {String(deg).padStart(3, '0')}°
        </text>
      )
    }
    return out
  }, [r, step])
}

function ArcSegments({ r, count, strokeWidth, color, gap = 0.06 }) {
  return useMemo(() => Array.from({ length: count }, (_, i) => {
    const s = (i / count) * 2 * Math.PI, e = ((i + 1) / count) * 2 * Math.PI - gap
    const x1 = CX + r * Math.cos(s), y1 = CY + r * Math.sin(s)
    const x2 = CX + r * Math.cos(e), y2 = CY + r * Math.sin(e)
    return <path key={i} d={`M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`}
      fill="none" stroke={color} strokeWidth={strokeWidth} opacity="0.72" />
  }), [r, count, strokeWidth, color, gap])
}

// Scanning sweep arc
function SweepArc({ r, speed = 1 }) {
  const [angle, setAngle] = useState(0)
  useEffect(() => {
    let frame, start = null
    const tick = (ts) => {
      if (!start) start = ts
      setAngle(((ts - start) / 1000 * speed * 360) % 360)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [speed])

  const sweep = 70 // degrees
  const a1 = (angle - Math.PI / 2) * Math.PI / 180 * (180 / Math.PI)
  const startRad = (angle - 90) * Math.PI / 180
  const endRad   = (angle + sweep - 90) * Math.PI / 180
  const x1 = CX + r * Math.cos(startRad), y1 = CY + r * Math.sin(startRad)
  const x2 = CX + r * Math.cos(endRad),   y2 = CY + r * Math.sin(endRad)

  return (
    <g>
      {/* Gradient sweep fill */}
      <path d={`M ${CX} ${CY} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`}
        fill="url(#sweepGrad)" opacity="0.12" />
      {/* Leading edge line */}
      <line x1={CX} y1={CY} x2={x2} y2={y2} stroke="#00d4ff" strokeWidth="0.8" opacity="0.6" />
    </g>
  )
}

// Blinking target crosshair
function TargetReticle({ x, y, size = 12, color = '#00d4ff', opacity = 0.7 }) {
  return (
    <g stroke={color} strokeWidth="0.8" opacity={opacity} fill="none">
      <line x1={x - size} y1={y} x2={x - size * 0.4} y2={y} />
      <line x1={x + size * 0.4} y1={y} x2={x + size} y2={y} />
      <line x1={x} y1={y - size} x2={x} y2={y - size * 0.4} />
      <line x1={x} y1={y + size * 0.4} x2={x} y2={y + size} />
      <circle cx={x} cy={y} r={size * 0.25} />
    </g>
  )
}

// Hex corner decorations
function HexCorner({ cx, cy, r = 14, rotation = 0, color = '#00d4ff', opacity = 0.6 }) {
  const pts = useMemo(() => {
    return Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + rotation
      return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`
    }).join(' ')
  }, [cx, cy, r, rotation])
  return <polygon points={pts} fill="none" stroke={color} strokeWidth="0.8" opacity={opacity} />
}

// Small data label
function DataTag({ x, y, label, value, anchor = 'start' }) {
  return (
    <g fontFamily="'Courier New',monospace" fontSize="6.5" fill="#00d4ff" opacity="0.7">
      <text x={x} y={y} textAnchor={anchor} letterSpacing="1">{label}</text>
      <text x={x} y={y + 9} textAnchor={anchor} fill="#00ffcc" letterSpacing="0.5">{value}</text>
    </g>
  )
}

export default function HUDRings({ listening, thinking, speaking }) {
  const s = thinking ? 'thinking' : listening ? 'listening' : speaking ? 'speaking' : 'idle'

  return (
    <svg viewBox="0 0 600 600" width="100%" height="100%"
      className={`hud-rings hud-rings--${s}`}
      style={{ pointerEvents: 'none' }}>

      <defs>
        <filter id="glow">
          <feGaussianBlur stdDeviation="2.5" result="b" />
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <filter id="glow-strong">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <radialGradient id="sweepGrad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#00d4ff" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#00d4ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="arcFade" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#00d4ff" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#00d4ff" stopOpacity="0.1" />
        </linearGradient>
      </defs>

      {/* ── Background faint circles ── */}
      <circle cx={CX} cy={CY} r={240} fill="none" stroke="#001833" strokeWidth={40} opacity={0.35} />
      <circle cx={CX} cy={CY} r={180} fill="none" stroke="#000f22" strokeWidth={20} opacity={0.25} />

      {/* ── Outermost reference ring — static ── */}
      <g>
        <circle cx={CX} cy={CY} r={282} fill="none" stroke="#00d4ff" strokeWidth={0.5} opacity={0.22} />
        <Ticks r={282} count={72}  tickLen={5}  strokeWidth={0.5} color="#00d4ff" majorEvery={6} />
        <Ticks r={282} count={12}  tickLen={16} strokeWidth={1.2} color="#00d4ff" />
        <DegreeLabels r={265} step={30} />
      </g>

      {/* ── Slow-rotating outer arc ring ── */}
      <g className="spin-cw-20s" filter="url(#glow)">
        <ArcSegments r={270} count={8}  strokeWidth={1.4} color="#00d4ff" gap={0.07} />
      </g>

      {/* ── CCW outer ring ── */}
      <g className="spin-ccw-14s">
        <circle cx={CX} cy={CY} r={258} fill="none" stroke="#0055aa" strokeWidth={0.4} opacity={0.3} />
        <ArcSegments r={258} count={12} strokeWidth={0.9} color="#0077cc" gap={0.05} />
      </g>

      {/* ── Extra outer rings ── */}
      <g className="spin-cw-12s" opacity={0.4}>
        <ArcSegments r={292} count={16} strokeWidth={0.8} color="#00aaff" gap={0.08} />
      </g>
      <g className="spin-ccw-18s" opacity={0.28}>
        <ArcSegments r={296} count={24} strokeWidth={0.6} color="#0066cc" gap={0.06} />
      </g>
      <g className="spin-cw-9s" opacity={0.22}>
        <ArcSegments r={299} count={32} strokeWidth={0.5} color="#004499" gap={0.05} />
      </g>

      {/* ── Inner boundary — bright border ── */}
      <g filter="url(#glow)">
        <circle cx={CX} cy={CY} r={242} fill="none" stroke="#00d4ff" strokeWidth={1.6} opacity={0.6} />
        <Ticks r={242} count={48} tickLen={7} strokeWidth={0.7} color="#00aaff" majorEvery={4} />
      </g>

      {/* ── Inner fast-spin rings ── */}
      <g className="spin-cw-6s" filter="url(#glow)">
        <ArcSegments r={232} count={6}  strokeWidth={1.2} color="#00ffcc" gap={0.12} />
      </g>
      <g className="spin-ccw-5s">
        <ArcSegments r={224} count={10} strokeWidth={0.8} color="#0088ff" gap={0.09} />
      </g>
      <g className="spin-cw-4s" opacity={0.6}>
        <ArcSegments r={216} count={14} strokeWidth={0.7} color="#00d4ff" gap={0.08} />
      </g>
      <g className="spin-ccw-7s" opacity={0.5}>
        <ArcSegments r={208} count={18} strokeWidth={0.6} color="#00aaff" gap={0.07} />
      </g>
      <g className="spin-cw-8s" opacity={0.4}>
        <ArcSegments r={200} count={20} strokeWidth={0.5} color="#0066cc" gap={0.06} />
      </g>

      {/* ── Corner brackets ── */}
      {[[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy],i) => (
        <g key={i} transform={`translate(${CX+sx*289},${CY+sy*289})`}
          stroke="#00d4ff" strokeWidth="1.5" fill="none" opacity="0.55">
          <line x1={0} y1={0} x2={sx*-22} y2={0} />
          <line x1={0} y1={0} x2={0} y2={sy*-22} />
          <line x1={sx*-22} y1={0} x2={sx*-22} y2={sy*-5} />
          <line x1={0} y1={sy*-22} x2={sx*-5} y2={sy*-22} />
        </g>
      ))}

      {/* ── Hex corner ornaments ── */}
      {[[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy],i) => (
        <HexCorner key={i}
          cx={CX + sx * 280} cy={CY + sy * 280}
          r={10} rotation={Math.PI/6 * i}
          color="#00d4ff" opacity={0.35} />
      ))}


      {/* ── Diagonal accent lines ── */}
      <g stroke="#00d4ff" strokeWidth="0.4" opacity="0.12">
        {[45, 135, 225, 315].map(deg => {
          const a = deg * Math.PI / 180
          return <line key={deg}
            x1={CX + 242 * Math.cos(a)} y1={CY + 242 * Math.sin(a)}
            x2={CX + 282 * Math.cos(a)} y2={CY + 282 * Math.sin(a)} />
        })}
      </g>

      {/* ── Targeting reticles at cardinal points on mid ring ── */}
      {[0, 90, 180, 270].map(deg => {
        const a = (deg - 90) * Math.PI / 180
        const r = 248
        return <TargetReticle key={deg}
          x={CX + r * Math.cos(a)} y={CY + r * Math.sin(a)}
          size={9} color="#00ffcc" opacity={0.5} />
      })}

      {/* ── Data tags around the outer ring ── */}
      <DataTag x={18}  y={24}  label="SYS.CORE"  value="ONLINE" />
      <DataTag x={18}  y={560} label="UPLINK"     value="ACTIVE" />
      <DataTag x={582} y={24}  label="SHIELD"     value="100%" anchor="end" />
      <DataTag x={582} y={560} label="NEURAL"     value="v4.1" anchor="end" />

      {/* ── Small mid-ring data labels ── */}
      <DataTag x={CX+252} y={CY-8}  label="AZ" value="000°" anchor="start" />
      <DataTag x={CX-275} y={CY-8}  label="AZ" value="180°" anchor="end"   />
      <DataTag x={CX-8}   y={CY-255} label="EL" value="090°" anchor="middle" />
      <DataTag x={CX-8}   y={CY+262} label="EL" value="270°" anchor="middle" />

      {/* ── Bottom status arc ── */}
      <g className="spin-cw-18s" filter="url(#glow)" opacity="0.7">
        <ArcSegments r={186} count={4} strokeWidth={1.0} color="#00ffcc" gap={0.4} />
      </g>
      <g className="spin-ccw-12s" opacity="0.5">
        <ArcSegments r={178} count={6} strokeWidth={0.8} color="#0088ff" gap={0.25} />
      </g>

    </svg>
  )
}
