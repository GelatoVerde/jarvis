import { useRef, useMemo, useEffect, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Points, PointMaterial } from '@react-three/drei'
import * as THREE from 'three'
import gsap from 'gsap'

// ── Ring definitions ─────────────────────────────────────────────────────────
const RING_DEFS = [
  { radius:1.08, tilt:0,                  speed: 2.4,  color:'#aaffff', dotCount:50,  dotSize:0.032, opacity:0.95 },
  { radius:1.14, tilt:Math.PI/2,          speed:-2.0,  color:'#00ffff', dotCount:55,  dotSize:0.028, opacity:0.90 },
  { radius:1.20, tilt:Math.PI/4,          speed: 1.7,  color:'#00d4ff', dotCount:60,  dotSize:0.026, opacity:0.88 },
  { radius:1.26, tilt:Math.PI*3/4,        speed:-1.8,  color:'#44eeff', dotCount:58,  dotSize:0.028, opacity:0.85 },
  { radius:1.32, tilt:Math.PI/6,          speed: 1.5,  color:'#0099ff', dotCount:52,  dotSize:0.024, opacity:0.82 },
  { radius:1.38, tilt:Math.PI*5/6,        speed:-1.4,  color:'#00ccff', dotCount:65,  dotSize:0.022, opacity:0.78 },
  { radius:1.50, tilt:0,                  speed: 0.90, color:'#00d4ff', dotCount:110, dotSize:0.030, opacity:0.92 },
  { radius:1.58, tilt:Math.PI/3,          speed:-0.75, color:'#0066ff', dotCount:100, dotSize:0.028, opacity:0.88 },
  { radius:1.66, tilt:Math.PI*2/3,        speed: 0.95, color:'#00eeff', dotCount:105, dotSize:0.030, opacity:0.90 },
  { radius:1.74, tilt:Math.PI*5/6,        speed:-0.82, color:'#0088ff', dotCount: 95, dotSize:0.026, opacity:0.85 },
  { radius:1.82, tilt:Math.PI/2+0.4,     speed: 0.78, color:'#00bbff', dotCount:100, dotSize:0.028, opacity:0.82 },
  { radius:1.90, tilt:Math.PI/5,          speed:-0.90, color:'#44ffff', dotCount: 90, dotSize:0.024, opacity:0.78 },
  { radius:2.02, tilt:Math.PI/8,          speed: 0.58, color:'#00d4ff', dotCount:130, dotSize:0.034, opacity:0.80 },
  { radius:2.14, tilt:Math.PI*3/5,        speed:-0.50, color:'#0099dd', dotCount:120, dotSize:0.030, opacity:0.74 },
  { radius:2.26, tilt:Math.PI/1.4,        speed: 0.48, color:'#aaffff', dotCount:125, dotSize:0.032, opacity:0.70 },
  { radius:2.38, tilt:Math.PI*7/8,        speed:-0.42, color:'#0055cc', dotCount:115, dotSize:0.026, opacity:0.65 },
  { radius:2.50, tilt:Math.PI/1.7,        speed: 0.38, color:'#00eeff', dotCount:135, dotSize:0.034, opacity:0.60 },
  { radius:2.65, tilt:Math.PI*4/5,        speed:-0.26, color:'#0066ee', dotCount:130, dotSize:0.030, opacity:0.50 },
  { radius:2.80, tilt:Math.PI/3.5,        speed: 0.24, color:'#00aaff', dotCount:140, dotSize:0.034, opacity:0.44 },
  { radius:2.96, tilt:Math.PI*3/7,        speed:-0.20, color:'#00d4ff', dotCount:145, dotSize:0.030, opacity:0.38 },
  { radius:3.14, tilt:Math.PI/4.5,        speed: 0.14, color:'#00bbff', dotCount:155, dotSize:0.026, opacity:0.26 },
  { radius:3.34, tilt:Math.PI*2/3,        speed:-0.10, color:'#0077cc', dotCount:160, dotSize:0.022, opacity:0.18 },
  { radius:3.58, tilt:Math.PI/2.8,        speed: 0.08, color:'#00d4ff', dotCount:170, dotSize:0.018, opacity:0.12 },
  { radius:3.85, tilt:Math.PI*3/4,        speed:-0.06, color:'#004499', dotCount:175, dotSize:0.014, opacity:0.08 },
]

// ── DottedRing with visibility control ───────────────────────────────────────
function DottedRing({ def, groupRef, visible }) {
  const { radius, tilt, dotCount, dotSize, color, opacity } = def
  const positions = useMemo(() => {
    const pos = new Float32Array(dotCount * 3)
    for (let i = 0; i < dotCount; i++) {
      const a = (i / dotCount) * Math.PI * 2
      pos[i*3]   = Math.cos(a) * radius
      pos[i*3+1] = Math.sin(a) * radius
      pos[i*3+2] = 0
    }
    return pos
  }, [radius, dotCount])

  if (!visible) return null

  return (
    <group rotation={[tilt, 0, 0]}>
      <group ref={groupRef}>
        <Points positions={positions} stride={3}>
          <PointMaterial size={dotSize} color={color} sizeAttenuation
            transparent opacity={opacity} depthWrite={false} />
        </Points>
      </group>
    </group>
  )
}

// ── All rings with sequential reveal ─────────────────────────────────────────
function AllRings({ visibleCount }) {
  const ringRefs = useRef(RING_DEFS.map(() => null))
  const setRef = (i) => (el) => { ringRefs.current[i] = el }

  useFrame((_, delta) => {
    ringRefs.current.forEach((ref, i) => {
      if (ref) ref.rotation.z += delta * RING_DEFS[i].speed
    })
  })

  return (
    <>
      {RING_DEFS.map((def, i) => (
        <DottedRing key={i} def={def} groupRef={setRef(i)} visible={i < visibleCount} />
      ))}
    </>
  )
}

// ── Equatorial rings ─────────────────────────────────────────────────────────
const EQ_RINGS = [
  { radius:1.12, speed: 1.8,  color:'#aaffff', opacity:0.55 },
  { radius:1.55, speed:-1.1,  color:'#00d4ff', opacity:0.40 },
  { radius:2.10, speed: 0.7,  color:'#0088ff', opacity:0.30 },
  { radius:2.80, speed:-0.5,  color:'#00ccff', opacity:0.20 },
]

function EquatorialRings({ visible }) {
  const refs = useRef(EQ_RINGS.map(() => null))
  const setRef = (i) => (el) => { refs.current[i] = el }

  useFrame((_, delta) => {
    refs.current.forEach((ref, i) => {
      if (ref) ref.rotation.z += delta * EQ_RINGS[i].speed
    })
  })

  if (!visible) return null

  return (
    <>
      {EQ_RINGS.map((r, i) => (
        <mesh key={i} ref={setRef(i)} rotation={[Math.PI/2, 0, 0]}>
          <torusGeometry args={[r.radius, 0.004, 4, 160]} />
          <meshBasicMaterial color={r.color} transparent opacity={r.opacity} depthWrite={false} />
        </mesh>
      ))}
    </>
  )
}

// ── Shockwave ring (expands on ignition) ─────────────────────────────────────
function Shockwave({ trigger }) {
  const ref1 = useRef()
  const mat1 = useRef()
  const ref2 = useRef()
  const mat2 = useRef()
  const started = useRef(false)
  const time = useRef(0)

  useEffect(() => {
    if (trigger && !started.current) {
      started.current = true
      time.current = 0
    }
  }, [trigger])

  useFrame((_, delta) => {
    if (!started.current) return
    time.current += delta

    // First shockwave — fast, bright
    if (ref1.current && mat1.current) {
      const s = Math.min(time.current * 3.5, 8)
      ref1.current.scale.setScalar(s)
      mat1.current.opacity = Math.max(0, 0.9 - time.current * 0.8)
    }

    // Second shockwave — slower, wider, delayed
    if (ref2.current && mat2.current && time.current > 0.3) {
      const t2 = time.current - 0.3
      const s = Math.min(t2 * 2.5, 10)
      ref2.current.scale.setScalar(s)
      mat2.current.opacity = Math.max(0, 0.5 - t2 * 0.5)
    }
  })

  if (!trigger) return null

  return (
    <>
      <mesh ref={ref1} scale={[0.3, 0.3, 0.3]}>
        <ringGeometry args={[0.85, 1.0, 64]} />
        <meshBasicMaterial ref={mat1} color="#00eeff" transparent opacity={0.9}
          side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={ref2} scale={[0.1, 0.1, 0.1]}>
        <ringGeometry args={[0.9, 0.95, 64]} />
        <meshBasicMaterial ref={mat2} color="#0088ff" transparent opacity={0}
          side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </>
  )
}

// ── Camera controller for boot animation ─────────────────────────────────────
function BootCamera({ bootPhase }) {
  const { camera } = useThree()
  const targetY = useRef(-4)
  const currentY = useRef(-4)

  useEffect(() => {
    if (bootPhase === 0) {
      targetY.current = -4  // camera far below
      currentY.current = -4
      camera.position.set(0, -4, 4.2)
    } else if (bootPhase === 1) {
      targetY.current = 0  // slow dramatic rise
    } else {
      targetY.current = 0
    }
  }, [bootPhase, camera])

  useFrame((_, delta) => {
    // Very slow smooth rise for drama
    const speed = bootPhase === 1 ? 0.7 : bootPhase === 2 ? 1.5 : 3.0
    currentY.current += (targetY.current - currentY.current) * delta * speed
    camera.position.y = currentY.current
    camera.lookAt(0, 0, 0)
  })

  return null
}

// ── Pulse ring ───────────────────────────────────────────────────────────────
function PulseRing({ listening, thinking }) {
  const ref = useRef()
  const matRef = useRef()
  const phase = useRef(0)

  useFrame((_, delta) => {
    if (!ref.current || !matRef.current) return
    const active = listening || thinking
    phase.current += delta * (active ? (thinking ? 1.8 : 1.2) : 0.4)
    const t = phase.current % 1
    const maxScale = active ? 3.8 : 2.4
    ref.current.scale.setScalar(1.0 + t * maxScale)
    matRef.current.opacity = Math.max(0, (active ? 0.55 : 0.18) * (1 - t))
  })

  return (
    <mesh ref={ref}>
      <ringGeometry args={[0.88, 0.92, 64]} />
      <meshBasicMaterial ref={matRef} color={thinking ? '#0088ff' : '#00d4ff'}
        transparent side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  )
}

// ── Core components (unchanged) ──────────────────────────────────────────────
function CoreSphere({ listening, thinking }) {
  const meshRef = useRef()
  const matRef = useRef()

  useEffect(() => {
    if (!matRef.current) return
    gsap.to(matRef.current, { emissiveIntensity: thinking ? 8 : listening ? 5 : 2.5, duration: 0.35 })
  }, [listening, thinking])

  useFrame((state, delta) => {
    if (!meshRef.current) return
    meshRef.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 1.5) * 0.028)
    meshRef.current.rotation.y += delta * 0.25
    meshRef.current.rotation.x += delta * 0.09
  })

  return (
    <mesh ref={meshRef}>
      <icosahedronGeometry args={[0.88, 2]} />
      <meshStandardMaterial ref={matRef} color="#00aaff" emissive="#0066ff"
        emissiveIntensity={2.5} wireframe toneMapped={false} />
    </mesh>
  )
}

function OuterShell() {
  const ref = useRef()
  useFrame((state, delta) => {
    if (!ref.current) return
    ref.current.rotation.y -= delta * 0.12
    ref.current.rotation.z += delta * 0.06
    ref.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 0.9 + 1) * 0.015)
  })
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[1.05, 1]} />
      <meshStandardMaterial color="#004488" emissive="#003366"
        emissiveIntensity={1.2} wireframe toneMapped={false} opacity={0.45} transparent />
    </mesh>
  )
}

function InnerCore({ listening, thinking }) {
  const ref = useRef()
  const matRef = useRef()
  useEffect(() => {
    if (!matRef.current) return
    gsap.to(matRef.current, { emissiveIntensity: thinking ? 28 : listening ? 22 : 16, duration: 0.3 })
  }, [listening, thinking])
  useFrame((state) => {
    if (!ref.current) return
    ref.current.scale.setScalar(0.85 + Math.sin(state.clock.elapsedTime * 2.5) * 0.09)
  })
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.36, 16, 16]} />
      <meshStandardMaterial ref={matRef} color="#ffffff" emissive="#00ddff"
        emissiveIntensity={16} toneMapped={false} />
    </mesh>
  )
}

function OrbitalFlares() {
  const ref = useRef()
  const positions = useMemo(() => {
    const p = new Float32Array(6 * 3)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      p[i*3] = Math.cos(a) * 0.55; p[i*3+1] = Math.sin(a) * 0.55; p[i*3+2] = 0
    }
    return p
  }, [])
  useFrame((state, delta) => {
    if (!ref.current) return
    ref.current.rotation.z += delta * 1.6
    ref.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.4) * 0.8
  })
  return (
    <group ref={ref}>
      <Points positions={positions} stride={3}>
        <PointMaterial size={0.045} color="#ffffff" sizeAttenuation transparent opacity={0.9} depthWrite={false} />
      </Points>
    </group>
  )
}

function Nebula() {
  const ref = useRef()
  const { positions } = useMemo(() => {
    const count = 1400
    const pos = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    const c1 = new THREE.Color('#00aaff')
    const c2 = new THREE.Color('#0044cc')
    const c3 = new THREE.Color('#00ffcc')
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = 1.15 + Math.random() * 1.5
      pos[i*3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i*3+1] = r * Math.sin(phi) * Math.sin(theta)
      pos[i*3+2] = r * Math.cos(phi)
      const c = Math.random() < 0.4 ? c1 : Math.random() < 0.7 ? c2 : c3
      col[i*3] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b
    }
    return { positions: pos, colors: col }
  }, [])
  useFrame((state, delta) => {
    if (!ref.current) return
    ref.current.rotation.y += delta * 0.018
  })
  return (
    <group ref={ref}>
      <Points positions={positions} stride={3}>
        <PointMaterial size={0.009} color="#0066cc" sizeAttenuation transparent opacity={0.15} depthWrite={false} />
      </Points>
    </group>
  )
}

function Sparks() {
  const ref = useRef()
  const positions = useMemo(() => {
    const p = new Float32Array(280 * 3)
    for (let i = 0; i < 280; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = 1.0 + Math.random() * 0.18
      p[i*3] = r*Math.sin(phi)*Math.cos(theta)
      p[i*3+1] = r*Math.sin(phi)*Math.sin(theta)
      p[i*3+2] = r*Math.cos(phi)
    }
    return p
  }, [])
  useFrame((_, delta) => {
    if (!ref.current) return
    ref.current.rotation.y += delta * 0.05
    ref.current.rotation.z += delta * 0.04
  })
  return (
    <group ref={ref}>
      <Points positions={positions} stride={3}>
        <PointMaterial size={0.016} color="#00eeff" sizeAttenuation transparent opacity={0.5} depthWrite={false} />
      </Points>
    </group>
  )
}

// ── Ambient floating particles (dust motes) ──────────────────────────────────
function AmbientParticles() {
  const ref = useRef()
  const positions = useMemo(() => {
    const count = 200
    const p = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      p[i*3]   = (Math.random() - 0.5) * 12
      p[i*3+1] = (Math.random() - 0.5) * 12
      p[i*3+2] = (Math.random() - 0.5) * 8
    }
    return p
  }, [])

  useFrame((_, delta) => {
    if (!ref.current) return
    ref.current.rotation.y += delta * 0.008
    ref.current.rotation.x += delta * 0.003
  })

  return (
    <group ref={ref}>
      <Points positions={positions} stride={3}>
        <PointMaterial size={0.015} color="#003366" sizeAttenuation transparent opacity={0.3} depthWrite={false} />
      </Points>
    </group>
  )
}

// ── Main scene with boot animation ───────────────────────────────────────────
function Scene({ listening, thinking, bootPhase }) {
  // Sequential ring reveal: rings appear one by one during phase 4+
  const [visibleRings, setVisibleRings] = useState(0)
  const [showEqRings, setShowEqRings] = useState(false)
  const [showShockwave, setShowShockwave] = useState(false)
  const [showCore, setShowCore] = useState(false)

  useEffect(() => {
    if (bootPhase >= 1) setShowCore(true)
    if (bootPhase >= 3) setShowShockwave(true)
    if (bootPhase >= 4) {
      // Reveal rings sequentially over ~3 seconds
      let count = 0
      const interval = setInterval(() => {
        count += 2
        setVisibleRings(Math.min(count, RING_DEFS.length))
        if (count >= RING_DEFS.length) {
          clearInterval(interval)
          setShowEqRings(true)
        }
      }, 120)
      return () => clearInterval(interval)
    }
  }, [bootPhase])

  // After boot is done, show everything
  useEffect(() => {
    if (bootPhase >= 5) {
      setVisibleRings(RING_DEFS.length)
      setShowEqRings(true)
      setShowCore(true)
    }
  }, [bootPhase])

  return (
    <>
      <BootCamera bootPhase={bootPhase} />
      <ambientLight intensity={0.04} />
      <pointLight position={[0, 0, 0]} intensity={5} color="#00aaff" distance={12} />
      <pointLight position={[3, 2, 2]} intensity={0.8} color="#0044ff" distance={10} />
      <pointLight position={[-3, -2, -1]} intensity={0.5} color="#00ffcc" distance={10} />

      <AmbientParticles />

      {showCore && (
        <>
          <InnerCore listening={listening} thinking={thinking} />
          <CoreSphere listening={listening} thinking={thinking} />
          <OuterShell />
          <OrbitalFlares />
          <Sparks />
          <Nebula />
          <PulseRing listening={listening} thinking={thinking} />
        </>
      )}

      <Shockwave trigger={showShockwave} />
      <AllRings visibleCount={visibleRings} />
      <EquatorialRings visible={showEqRings} />
    </>
  )
}

export default function OrbScene({ listening = false, thinking = false, bootPhase = 5 }) {
  return (
    <Canvas
      camera={{ position: [0, -4, 4.2], fov: 55, near: 0.1, far: 100 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0)
        gl.shadowMap.enabled = false
      }}
      dpr={[1, 1.5]}
    >
      <Scene listening={listening} thinking={thinking} bootPhase={bootPhase} />
    </Canvas>
  )
}
