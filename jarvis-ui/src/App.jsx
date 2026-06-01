import { useState, useRef, useCallback, useEffect } from 'react'
import OrbScene from './OrbScene'
import BootSequence from './BootSequence'
import { playBootHum, playIgnition, playChime, playWakeActivation } from './sounds'
import './index.css'

const API = 'http://localhost:8000'

const STATUS_LABELS = {
  idle:     '● STANDBY',
  listening:'◉ LISTENING',
  thinking: '◈ PROCESSING',
  speaking: '◎ RESPONDING',
  error:    '✕ ERROR',
}

const LOG_LINES = [
  'NEURAL INTERFACE INITIALIZED',
  'THREAT ANALYSIS: CLEAR',
  'BIOMETRIC LOCK: DISENGAGED',
  'ARC REACTOR OUTPUT: NOMINAL',
  'PERIMETER SCAN: NEGATIVE',
  'ENCRYPTION HANDSHAKE: OK',
  'UPLINK ESTABLISHED: 99.8ms',
  'WHISPER ENGINE: READY',
  'LLM CONTEXT LOADED: 128K',
  'VOICE SYNTHESIS: ONLINE',
  'TARGETING SYSTEM: STANDBY',
  'SUIT INTEGRITY: 100%',
]

// VAD tuning — auto-stop after this much silence following detected speech
const VAD_SILENCE_MS    = 2000    // 2s of silence before auto-stop
const VAD_SPEECH_THRESH = 0.012   // RMS amplitude over this counts as speech (very sensitive)
const VAD_MIN_SPEECH_MS = 800     // need at least this much speech before silence-stop arms
const REC_MAX_MS        = 30000   // hard ceiling
const REC_MIN_MS        = 3000    // minimum 3s recording before VAD can auto-stop

// ─────────────────────────────────────────────────────────────────────────────
//  Small UI atoms (unchanged from before)
// ─────────────────────────────────────────────────────────────────────────────

function Bar({ label, value, color = '#00d4ff' }) {
  return (
    <div className="bar-row">
      <span className="bar-label">{label}</span>
      <div className="bar-track">
        <div className="bar-fill" style={{ width:`${value}%`, background:color }} />
      </div>
      <span className="bar-value">{value}%</span>
    </div>
  )
}

function CircleGauge({ value = 72, label = 'EFFICIENCY', color = '#00d4ff' }) {
  const r = 30, circ = 2 * Math.PI * r, dash = (value / 100) * circ
  return (
    <div className="circle-gauge">
      <svg width="74" height="74" viewBox="0 0 74 74">
        <circle cx="37" cy="37" r={r} fill="none" stroke="#001a2e" strokeWidth="5" />
        <circle cx="37" cy="37" r={r} fill="none" stroke={color} strokeWidth="5"
          strokeDasharray={`${dash} ${circ}`} strokeDashoffset={circ * 0.25} strokeLinecap="round" opacity="0.88" />
        <text x="37" y="37" textAnchor="middle" dominantBaseline="middle"
          fill={color} fontSize="12" fontFamily="'Courier New',monospace" fontWeight="bold">{value}</text>
      </svg>
      <span className="gauge-label">{label}</span>
    </div>
  )
}

function Panel({ title, tag, tagColor, children, className = '' }) {
  return (
    <div className={`hud-panel ${className}`}>
      <div className="panel-header">
        <span className="panel-title">{title}</span>
        {tag && <span className="panel-tag" style={tagColor ? { color: tagColor, borderColor: tagColor+'44' } : {}}>{tag}</span>}
      </div>
      <div className="panel-body">{children}</div>
    </div>
  )
}

function DataList({ items }) {
  return (
    <ul className="data-list">
      {items.map(([k, v, ok], i) => (
        <li key={i} className="data-list-item">
          <span className="dl-key">{k}</span>
          <span className={`dl-val ${ok ? 'ok' : 'warn'}`}>{v}</span>
        </li>
      ))}
    </ul>
  )
}

function MiniRadar({ live }) {
  const points = [live.cpu, live.net, live.mem, live.pwr, 75, 60]
  const n = points.length
  const cx = 44, cy = 44, r = 36
  const poly = points.map((v, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    const rv = (v / 100) * r
    return `${cx + rv * Math.cos(a)},${cy + rv * Math.sin(a)}`
  }).join(' ')
  const axes = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`
  })
  return (
    <svg width="88" height="88" viewBox="0 0 88 88">
      {[0.25, 0.5, 0.75, 1].map(s => (
        <polygon key={s} fill="none" stroke="#00d4ff" strokeWidth="0.4" opacity="0.2"
          points={axes.map((_, i) => {
            const a = (i / n) * Math.PI * 2 - Math.PI / 2
            return `${cx + r * s * Math.cos(a)},${cy + r * s * Math.sin(a)}`
          }).join(' ')} />
      ))}
      {axes.map((pt, i) => (
        <line key={i} x1={cx} y1={cy} x2={pt.split(',')[0]} y2={pt.split(',')[1]}
          stroke="#00d4ff" strokeWidth="0.4" opacity="0.25" />
      ))}
      <polygon points={poly} fill="rgba(0,212,255,0.15)" stroke="#00d4ff" strokeWidth="1" opacity="0.9" />
      <circle cx={cx} cy={cy} r="2" fill="#00d4ff" opacity="0.8" />
    </svg>
  )
}

function useLiveValues() {
  const [vals, setVals] = useState({
    cpu: 0, mem: 0, ram_used: 0, ram_total: 0,
    disk: 0, disk_used: 0, disk_total: 0,
    uptime: 0, net_sent: 0, net_recv: 0,
    services: { freellm: 'UNKNOWN', whisper: 'UNKNOWN', tts: 'UNKNOWN', api: 'ONLINE' },
    timings: { last_stt_ms: 0, last_llm_ms: 0, last_tts_ms: 0 },
    events: [],
  })
  useEffect(() => {
    let active = true
    const poll = async () => {
      try {
        const r = await fetch(`${API}/api/system`)
        const d = await r.json()
        if (!active) return
        setVals({
          cpu: d.stats.cpu_percent || 0,
          mem: d.stats.ram_percent || 0,
          ram_used: d.stats.ram_used_gb || 0,
          ram_total: d.stats.ram_total_gb || 0,
          disk: d.stats.disk_percent || 0,
          disk_used: d.stats.disk_used_gb || 0,
          disk_total: d.stats.disk_total_gb || 0,
          uptime: d.stats.uptime_hours || 0,
          net_sent: d.stats.net_sent_mb || 0,
          net_recv: d.stats.net_recv_mb || 0,
          services: d.services || {},
          timings: d.timings || {},
          events: d.events || [],
        })
      } catch { /* server not ready yet */ }
    }
    poll()
    const id = setInterval(poll, 2500)
    return () => { active = false; clearInterval(id) }
  }, [])
  return vals
}

function useClock() {
  const [time, setTime] = useState('')
  useEffect(() => {
    const tick = () => setTime(new Date().toLocaleTimeString('en-US', { hour12: false }))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
  return time
}

function useLogTicker() {
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setIdx(i => (i + 1) % LOG_LINES.length), 2800)
    return () => clearInterval(id)
  }, [])
  return LOG_LINES[idx]
}

// ─────────────────────────────────────────────────────────────────────────────
//  History panel
// ─────────────────────────────────────────────────────────────────────────────

function HistoryPanel({ open, onClose }) {
  const [messages, setMessages] = useState([])
  const [stats, setStats] = useState({ messages: 0, summaries: 0 })
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`${API}/api/history?limit=200`)
      const d = await r.json()
      setMessages(d.messages || [])
      setStats({ messages: d.messages_count ?? d.messages ?? 0, summaries: d.summaries ?? 0 })
    } catch { /* ignore */ }
    setLoading(false)
  }, [])

  useEffect(() => { if (open) refresh() }, [open, refresh])

  const wipe = async () => {
    if (!confirm('Wipe all conversation memory? This cannot be undone.')) return
    await fetch(`${API}/api/history/clear`, { method: 'POST' })
    await refresh()
  }

  if (!open) return null
  return (
    <div className="history-overlay" onClick={onClose}>
      <div className="history-panel" onClick={e => e.stopPropagation()}>
        <div className="history-header">
          <span className="history-title">CONVERSATION MEMORY</span>
          <div className="history-actions">
            <button className="history-btn" onClick={refresh}>↻ REFRESH</button>
            <button className="history-btn danger" onClick={wipe}>WIPE MEMORY</button>
            <button className="history-btn" onClick={onClose}>✕ CLOSE</button>
          </div>
        </div>
        <div className="history-stats">
          {loading ? 'LOADING…' : `${messages.length} TURNS LOADED`}
        </div>
        <div className="history-list">
          {messages.length === 0 && !loading && (
            <div className="history-empty">No history yet. Tap the orb and start talking.</div>
          )}
          {messages.map(m => (
            <div key={m.id} className={`history-msg history-msg-${m.role}`}>
              <span className="history-role">{m.role === 'user' ? 'DEV' : 'JARVIS'}</span>
              <span className="history-content">{m.content}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Sequential audio queue — plays MP3 chunks gaplessly as they arrive
// ─────────────────────────────────────────────────────────────────────────────

function makeAudioQueue() {
  const queue = []
  let current = null
  let stopped = false
  let onEmpty = null

  const playNext = () => {
    if (stopped) return
    if (queue.length === 0) {
      current = null
      if (onEmpty) onEmpty()
      return
    }
    const b64 = queue.shift()
    const audio = new Audio(`data:audio/mp3;base64,${b64}`)
    current = audio
    audio.onended = () => { current = null; playNext() }
    audio.onerror = () => { current = null; playNext() }
    audio.play().catch(() => { current = null; playNext() })
  }

  return {
    push(b64) {
      if (stopped) return
      queue.push(b64)
      if (!current) playNext()
    },
    stop() {
      stopped = true
      queue.length = 0
      if (current) {
        try { current.pause(); current.src = '' } catch { /* ignore */ }
        current = null
      }
    },
    onEmpty(fn) { onEmpty = fn },
    isPlaying() { return !!current || queue.length > 0 },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mic permission probe
// ─────────────────────────────────────────────────────────────────────────────

function MicPermissionGate({ state, onDismiss }) {
  if (state !== 'denied' && state !== 'blocked') return null
  return (
    <div className="mic-gate">
      <div className="mic-gate-box">
        <div className="mic-gate-title">⚠ MIC ACCESS REQUIRED</div>
        <p className="mic-gate-text">
          Browser microphone is blocked. Allow it to talk to Jarvis.
        </p>
        <ol className="mic-gate-steps">
          <li>Click the 🔒 lock icon in the URL bar → Microphone → Allow</li>
          <li>On macOS: System Settings → Privacy & Security → Microphone → enable your browser</li>
          <li>Reload the page</li>
        </ol>
        <button className="mic-gate-btn" onClick={onDismiss}>DISMISS</button>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main app
// ─────────────────────────────────────────────────────────────────────────────

export default function App() {
  const [booted, setBooted]           = useState(false)
  const [bootPhase, setBootPhase]     = useState(0)
  const [status, setStatus]           = useState('idle')

  // Sound effects on boot phases
  useEffect(() => {
    if (bootPhase === 1) playBootHum()
    if (bootPhase === 3) playIgnition()
  }, [bootPhase])
  const [transcript, setTranscript]   = useState('')
  const [response, setResponse]       = useState('')
  const [error, setError]             = useState('')
  const [recSeconds, setRecSeconds]   = useState(0)
  const [micLevel, setMicLevel]       = useState(0)        // 0..1 for visual
  const [micPermission, setMicPermission] = useState('unknown')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  const mediaRecorderRef = useRef(null)
  const streamRef        = useRef(null)
  const chunksRef        = useRef([])
  const recTimerRef      = useRef(null)
  const recStartRef      = useRef(0)

  const audioCtxRef      = useRef(null)
  const analyserRef      = useRef(null)
  const vadRafRef        = useRef(0)
  const speechFirstAtRef = useRef(0)
  const lastSpeechAtRef  = useRef(0)

  const abortRef         = useRef(null)
  const audioQueueRef    = useRef(null)

  const live  = useLiveValues()
  const clock = useClock()

  // ── Mic permission probe ──────────────────────────────────────────────────
  useEffect(() => {
    if (!navigator.permissions?.query) return
    navigator.permissions.query({ name: 'microphone' })
      .then(res => {
        setMicPermission(res.state)
        res.onchange = () => setMicPermission(res.state)
      })
      .catch(() => { /* unsupported, stay 'unknown' */ })
  }, [])

  // ── Wake word polling (disabled — tflite-runtime not available on Python 3.14)
  // Will be re-enabled when openwakeword ships ONNX models for hey_jarvis.
  // For now, use tap/space to activate.

  // ── Cleanup on unmount ────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      cancelAnimationFrame(vadRafRef.current)
      try { audioCtxRef.current?.close() } catch { /* ignore */ }
      streamRef.current?.getTracks().forEach(t => t.stop())
      audioQueueRef.current?.stop()
      abortRef.current?.abort()
    }
  }, [])

  // ── Interrupt: cancel stream + audio ──────────────────────────────────────
  const interrupt = useCallback(() => {
    abortRef.current?.abort()
    audioQueueRef.current?.stop()
    audioQueueRef.current = null
    setStatus('idle')
  }, [])

  // ── Streaming chat consumer ───────────────────────────────────────────────
  const runChatStream = useCallback(async (userText) => {
    setStatus('thinking')
    const queue = makeAudioQueue()
    audioQueueRef.current = queue
    queue.onEmpty(() => {
      // queue drained — only flip to idle if stream is also done (handled below)
    })

    const ac = new AbortController()
    abortRef.current = ac
    let firstAudioSeen = false
    let fullReply = ''

    try {
      const res = await fetch(`${API}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: userText }),
        signal: ac.signal,
      })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })

        // SSE frames are separated by blank lines
        let sep
        while ((sep = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, sep)
          buf = buf.slice(sep + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue
            const payload = line.slice(6).trim()
            if (!payload) continue
            let evt
            try { evt = JSON.parse(payload) } catch { continue }

            if (evt.type === 'token') {
              // Filter out tool call JSON blocks from display
              fullReply += evt.text
              // Don't show ```tool blocks or [searching...] to user
              const display = fullReply.replace(/```tool\s*\n?\{[^}]*\}\s*\n?```/g, '').replace(/\[searching\.\.\.\]/g, '⟳ ')
              setResponse(display.trim())
            } else if (evt.type === 'audio') {
              queue.push(evt.b64)
              if (!firstAudioSeen) {
                firstAudioSeen = true
                setStatus('speaking')
                playChime()
              }
            } else if (evt.type === 'done') {
              if (evt.reply) {
                // Clean tool artifacts from final display
                const clean = evt.reply.replace(/```tool\s*\n?\{[^}]*\}\s*\n?```/g, '').replace(/\[searching\.\.\.\]/g, '').trim()
                setResponse(clean)
              }
            } else if (evt.type === 'error') {
              throw new Error(evt.message || 'stream error')
            }
          }
        }
      }

      // wait for audio queue to drain, then idle
      const waitDrain = () => new Promise(resolve => {
        if (!queue.isPlaying()) return resolve()
        const id = setInterval(() => {
          if (!queue.isPlaying()) { clearInterval(id); resolve() }
        }, 120)
      })
      await waitDrain()
      setStatus('idle')

    } catch (err) {
      if (err.name === 'AbortError') {
        // user interrupted — already handled
        return
      }
      setError(err.message || 'Stream failed')
      setStatus('error')
      setTimeout(() => setStatus('idle'), 2500)
    } finally {
      abortRef.current = null
    }
  }, [])

  // ── Stop recording (server-side) ─────────────────────────────────────────
  const stopRecording = useCallback(async () => {
    clearInterval(recTimerRef.current)
    clearInterval(vadRafRef.current)
    clearTimeout(mediaRecorderRef.current)
    setMicLevel(0)

    if (status !== 'listening') return
    setStatus('thinking')

    // Stop server-side recording and get transcript
    let tx
    try {
      const r = await fetch(`${API}/api/mic/stop`, { method: 'POST' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.detail || 'Transcription failed')
      tx = d.transcript
      setTranscript(tx)
    } catch (err) {
      setError(err.message)
      setStatus('error')
      setTimeout(() => setStatus('idle'), 3000)
      return
    }

    // Stream the chat
    runChatStream(tx)
  }, [status, runChatStream])

  // ── Start recording with server-side mic ────────────────────────────────
  const startRecording = useCallback(async () => {
    setError('')
    setTranscript('')
    setResponse('')

    // Use server-side mic recording (bypasses browser audio capture issues)
    try {
      const r = await fetch(`${API}/api/mic/start`, { method: 'POST' })
      if (!r.ok) {
        const d = await r.json()
        throw new Error(d.detail || 'Failed to start mic')
      }
    } catch (e) {
      setError(`Mic error: ${e.message}`)
      return
    }

    setStatus('listening')
    setRecSeconds(0)
    recStartRef.current = performance.now()

    recTimerRef.current = setInterval(() => {
      const s = Math.floor((performance.now() - recStartRef.current) / 1000)
      setRecSeconds(s)
    }, 250)

    // Poll mic level for visualization
    const levelPoll = setInterval(async () => {
      try {
        const r = await fetch(`${API}/api/mic/level`)
        const d = await r.json()
        setMicLevel(d.level || 0)
      } catch { /* ignore */ }
    }, 150)
    vadRafRef.current = levelPoll  // reuse ref to store interval ID

    // Auto-stop after max time
    mediaRecorderRef.current = setTimeout(() => {
      stopRecording()
    }, REC_MAX_MS)
  }, [stopRecording])

  // ── Click handler: start / stop / interrupt ───────────────────────────────
  const handleClick = useCallback(() => {
    if (status === 'idle' || status === 'error') {
      startRecording()
    } else if (status === 'listening') {
      stopRecording()
    } else if (status === 'thinking' || status === 'speaking') {
      interrupt()
    }
  }, [status, startRecording, stopRecording, interrupt])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (!booted) return

      if (e.code === 'Space') {
        e.preventDefault()
        handleClick()
      } else if (e.code === 'Escape') {
        e.preventDefault()
        if (historyOpen) { setHistoryOpen(false); return }
        if (shortcutsOpen) { setShortcutsOpen(false); return }
        if (status === 'thinking' || status === 'speaking') interrupt()
        else if (status === 'listening') stopRecording()
      } else if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
        e.preventDefault()
        setShortcutsOpen(s => !s)
      } else if (e.key === 'h' || e.key === 'H') {
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault()
          setHistoryOpen(s => !s)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [booted, status, historyOpen, shortcutsOpen, handleClick, interrupt, stopRecording])

  return (
    <>
      <div className="jarvis-container" style={booted ? undefined : { position: 'fixed', inset: 0 }}>

        {/* Full-screen orb canvas */}
        <div className="orb-fullscreen" onClick={handleClick}>
          <OrbScene listening={status==='listening'} thinking={status==='thinking'} bootPhase={bootPhase} />
        </div>

        {/* HUD rings removed — 3D orbital rings on the orb are the visual now */}

        {/* Top bar */}
        <header className="hud-topbar">
          <div className="topbar-left">
            <span className="topbar-brand">J.A.R.V.I.S.</span>
            <span className="topbar-sub">MARK VII · ONLINE</span>
          </div>
          <div className="topbar-center">
            <span className="topbar-item">LAT 40.712°N</span>
            <span className="topbar-item">LON 74.006°W</span>
            <span className="topbar-item">ALT 12m</span>
            <span className="topbar-item topbar-clock">{clock}</span>
          </div>
          <div className="topbar-right">
            <span className="topbar-item">CPU {live.cpu}%</span>
            <span className="topbar-item">RAM {live.mem}%</span>
            <span className={`topbar-item status-${status}`}>{STATUS_LABELS[status]}</span>
            <button className="topbar-btn" onClick={() => setHistoryOpen(true)} title="History (H)">⌬ HIST</button>
            <button className="topbar-btn" onClick={() => setShortcutsOpen(true)} title="Shortcuts (?)">?</button>
          </div>
        </header>

        {/* Floating left panels */}
        <aside className="float-panels float-left">
          <Panel title="SYSTEM VITALS" tag="LIVE" tagColor="#00ffcc">
            <DataList items={[
              ['CPU',     `${live.cpu}%`,                    live.cpu < 80],
              ['RAM',     `${live.ram_used}/${live.ram_total} GB`, live.mem < 85],
              ['DISK',    `${live.disk_used}/${live.disk_total} GB`, live.disk < 90],
              ['UPTIME',  `${live.uptime}h`,                true],
              ['NET ↑',   `${live.net_sent} MB`,            true],
              ['NET ↓',   `${live.net_recv} MB`,            true],
            ]} />
          </Panel>

          <Panel title="SERVICES" tag={Object.values(live.services).every(s => s === 'ONLINE') ? 'ALL OK' : 'WARN'}
            tagColor={Object.values(live.services).every(s => s === 'ONLINE') ? '#00ffcc' : '#ffaa00'}>
            <DataList items={[
              ['FREELLM', live.services.freellm || '?', live.services.freellm === 'ONLINE'],
              ['WHISPER', live.services.whisper || '?', live.services.whisper === 'ONLINE'],
              ['TTS',     live.services.tts || '?',     live.services.tts === 'ONLINE'],
              ['API',     live.services.api || '?',     live.services.api === 'ONLINE'],
            ]} />
          </Panel>

          <Panel title="EVENT LOG" tag="LIVE" tagColor="#ffaa00">
            <div className="log-ticker">
              <span className="log-prefix">›</span>
              <span className="log-line">
                {live.events.length > 0 ? live.events[live.events.length - 1].msg : 'AWAITING INPUT'}
              </span>
            </div>
          </Panel>
        </aside>

        {/* Floating right panels */}
        <aside className="float-panels float-right">
          <Panel title="BIOSCAN" tag="LIVE" tagColor="#00ffcc">
            <div className="gauge-row">
              <CircleGauge value={Math.round(live.cpu)} label="CPU"  color="#00d4ff" />
              <CircleGauge value={Math.round(live.mem)} label="RAM" color="#00ffcc" />
            </div>
          </Panel>

          <Panel title="LATENCY" tag="MS">
            <DataList items={[
              ['STT',     `${live.timings.last_stt_ms || '—'}ms`, (live.timings.last_stt_ms || 0) < 5000],
              ['LLM',     `${live.timings.last_llm_ms || '—'}ms`, (live.timings.last_llm_ms || 0) < 3000],
              ['TTS',     `${live.timings.last_tts_ms || '—'}ms`, (live.timings.last_tts_ms || 0) < 2000],
              ['DISK',    `${live.disk}%`,                         live.disk < 90],
            ]} />
          </Panel>

          <Panel title="PERFORMANCE" tag="RADAR">
            <div className="radar-wrap">
              <MiniRadar live={{
                cpu: live.cpu,
                mem: live.mem,
                net: Math.min(100, (live.timings.last_llm_ms || 0) / 50),
                pwr: 100 - live.disk,
              }} />
              <div className="radar-labels">
                <span>CPU</span><span>LLM</span>
                <span>RAM</span><span>DISK</span>
              </div>
            </div>
          </Panel>
        </aside>

        {/* Center tap hint */}
        <div className="center-hint">
          {status==='idle'      && <span className="tap-hint">▸ TAP OR HIT SPACE TO SPEAK ◂</span>}
          {status==='listening' && (
            <span className="tap-hint listening">
              ◉ LISTENING {recSeconds}s — AUTO-STOPS ON SILENCE · TAP TO STOP
            </span>
          )}
          {status==='thinking'  && <span className="tap-hint thinking">◈ PROCESSING · TAP / ESC TO INTERRUPT</span>}
          {status==='speaking'  && <span className="tap-hint speaking">◎ RESPONDING · TAP / ESC TO INTERRUPT</span>}
        </div>

        {/* Conversation */}
        {(transcript || response || error) && (
          <div className="convo-float">
            {error      && <p className="convo-error">⚠ {error}</p>}
            {transcript && <p className="convo-transcript">❝ {transcript} ❞</p>}
            {response   && <p className="convo-response">{response}</p>}
          </div>
        )}

        {/* Footer */}
        <footer className="hud-footer">
          <span className="footer-item">DEV INDUSTRIES ©2026</span>
          <span className="footer-item">UPTIME {live.uptime}h</span>
          <span className="footer-item footer-live">SECURE LINK ●</span>
          <span className="footer-item">DISK {live.disk}%</span>
          <span className="footer-item">CPU {live.cpu}%</span>
        </footer>

        <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} />

        {shortcutsOpen && (
          <div className="history-overlay" onClick={() => setShortcutsOpen(false)}>
            <div className="history-panel shortcuts" onClick={e => e.stopPropagation()}>
              <div className="history-header">
                <span className="history-title">KEYBOARD SHORTCUTS</span>
                <button className="history-btn" onClick={() => setShortcutsOpen(false)}>✕ CLOSE</button>
              </div>
              <div className="shortcuts-list">
                <div className="shortcut-row"><kbd>SPACE</kbd><span>Talk / stop recording / interrupt</span></div>
                <div className="shortcut-row"><kbd>ESC</kbd><span>Interrupt response · close panels</span></div>
                <div className="shortcut-row"><kbd>H</kbd><span>Open conversation history</span></div>
                <div className="shortcut-row"><kbd>?</kbd><span>Toggle this help</span></div>
              </div>
            </div>
          </div>
        )}

        <MicPermissionGate state={micPermission} onDismiss={() => setMicPermission('unknown')} />

      </div>
      {!booted && <BootSequence onComplete={() => { setBootPhase(5); setBooted(true) }} onPhaseChange={setBootPhase} />}
    </>
  )
}
