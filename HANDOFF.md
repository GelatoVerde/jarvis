# Jarvis — Kiro Handoff Document
**Date:** 2026-05-27
**Status:** Streaming voice pipeline. Persistent memory. Auto-stop VAD. Interruptible.

---

## What This Is

A personal AI assistant called **J.A.R.V.I.S.** built for **Dev**, AI Engineer at Budgetly.
- **Voice in** → Whisper STT → **streamed LLM** (FreeLLMAPI, free) → **streamed ElevenLabs TTS** → **Voice out**
- Full Iron Man / cyberpunk HUD frontend with 3D orb, spinning orbital rings, boot animation
- Single command launch: `cd /Users/dev/Jarvis && ./start.sh`
- Frontend at: **http://localhost:5200** (NOT 5174 — FreeLLMAPI steals that port)

---

## Project Structure

```
/Users/dev/Jarvis/
├── .env                        ← API keys (gitignored — NEVER commit)
├── config.py                   ← All knobs (model, voice, prompts, memory)
├── db.py                       ← SQLite memory layer
├── server.py                   ← FastAPI: streaming chat + transcribe + history
├── start.sh                    ← Single launcher for all 3 services
├── data/jarvis.db              ← Persistent conversation memory (SQLite, WAL)
├── venv/                       ← Python virtual environment
├── freellmapi/                 ← Self-hosted free LLM proxy (cloned repo)
├── logs/                       ← api.log, ui.log, freellmapi.log
└── jarvis-ui/
    └── src/
        ├── App.jsx             ← VAD recording + SSE consumer + audio queue + shortcuts
        ├── OrbScene.jsx        ← Three.js 3D orb + 24 orbital rings
        ├── HUDRings.jsx        ← SVG outer HUD rings overlay
        ├── BootSequence.jsx    ← Startup animation (6s cinematic)
        ├── BootSequence.css    ← Boot animation styles
        └── index.css           ← All app styles
```

---

## API Keys (.env)

Located at `/Users/dev/Jarvis/.env`:

```
ELEVENLABS_API_KEY=...
FREELLMAPI_BASE_URL=http://localhost:3001/v1
FREELLMAPI_KEY=...
```

Optional overrides (read by `config.py`):
```
JARVIS_LLM_MODEL=auto                # FreeLLMAPI model id, "auto" routes
JARVIS_TTS_MODEL=eleven_flash_v2_5   # default — ~75ms first byte
JARVIS_VOICE_ID=onwK4e9ZLuTAKqWW03F9 # Daniel
JARVIS_MAX_TOKENS=300
JARVIS_TEMPERATURE=0.7
JARVIS_STT_MODEL=small               # tiny|base|small|medium|large-v3
```

---

## How to Start

```bash
cd /Users/dev/Jarvis
./start.sh
```

Then open **http://localhost:5200**.

The script starts 3 services in order with health checks:
1. **FreeLLMAPI** on port 3001 (auto-restart watchdog)
2. **Jarvis API** on port 8000 (FastAPI + Whisper)
3. **Jarvis UI** on port 5200 (Vite + React)

---

## Voice Flow (Streaming Edition)

```
User taps orb / hits SPACE
  → MediaRecorder + Web Audio AnalyserNode start
  → VAD watches RMS amplitude every animation frame
  → On 1.2s silence after detected speech → recording auto-stops
  → POST /api/transcribe (multipart) → { transcript }
  → POST /api/chat/stream (JSON) → Server-Sent Events:
       {type:"token", text}     ← live LLM text
       {type:"audio", b64}      ← MP3 chunks per sentence (sent through ElevenLabs flash)
       {type:"done", reply}     ← final full text
  → Frontend audio queue plays MP3 chunks back-to-back
  → User can tap / ESC at any time to interrupt the stream + audio
  → Conversation persisted to SQLite, summarized when long
```

First-spoken-byte latency: **~700–1100ms** after silence detected, vs ~3–5s before.

---

## API Endpoints

| Method | Path                    | Purpose                                            |
|--------|-------------------------|----------------------------------------------------|
| GET    | `/api/status`           | Health + memory stats                              |
| POST   | `/api/transcribe`       | Multipart audio → `{ transcript }`                 |
| POST   | `/api/chat/stream`      | `{ transcript }` → SSE token + audio events       |
| GET    | `/api/history?limit=N`  | Recent messages from SQLite                        |
| POST   | `/api/history/clear`    | Wipe persistent memory                             |
| POST   | `/api/chat`             | Legacy non-streaming (kept for fallback)           |

---

## Memory System

**Layer 1 — raw history.** Every user/assistant message goes into `data/jarvis.db` (`messages` table).

**Layer 2 — recent context.** Each turn loads `MEMORY_RECENT_TURNS` (default 10) most recent messages verbatim into the LLM prompt.

**Layer 3 — rolling summary.** When unsummarized messages exceed `MEMORY_SUMMARIZE_THRESHOLD` (24), background task asks the LLM to compress the older half into a 4–8 sentence memory note (stored in `summaries`). Summary is prepended to every future prompt.

**Effect:** Jarvis remembers projects, preferences, and unresolved threads forever, without context bloat. Surviving server restarts is automatic.

Wipe everything from the History panel ([H]) or `POST /api/history/clear`.

---

## Frontend Controls

| Action                              | How                                |
|-------------------------------------|------------------------------------|
| Start talking                       | Tap orb · `SPACE`                  |
| Stop recording early                | Tap orb · `SPACE` · `ESC`          |
| Auto-stop on silence                | Built-in (1.2s after speech)       |
| Interrupt Jarvis mid-sentence       | Tap orb · `SPACE` · `ESC`          |
| Open conversation history           | `H` · top-bar HIST button          |
| Toggle keyboard shortcuts           | `?`                                |
| Wipe all memory                     | History panel → WIPE MEMORY        |

---

## Tech Stack

### Backend
- **FastAPI** + uvicorn on port 8000
- **faster-whisper** `small` int8 CPU — STT
- **ffmpeg** WebM → 16kHz mono WAV + leading/trailing silence trim
- **OpenAI SDK → FreeLLMAPI** with `stream=True`
- **ElevenLabs** `eleven_flash_v2_5` (~75ms first byte)
- **SQLite (WAL mode)** for memory at `data/jarvis.db`

### Frontend
- React 19 + Vite 8 — port 5200
- React Three Fiber + @react-three/drei + Three.js
- Web Audio API `AnalyserNode` for client-side VAD
- `fetch` + `ReadableStream` for SSE consumption (no extra deps)
- GSAP for orb easing

### Python deps
```
fastapi, uvicorn, faster-whisper, elevenlabs, openai,
python-dotenv, numpy, pydantic
```

---

## Performance Notes (Don't Revert These)

1. **OrbScene single useFrame loop** — all 24 rings animated in one callback. Splitting into 24 hooks caused frame drops.
2. **App pre-mounts hidden during boot** — WebGL shaders compile in background so reveal is instant.
3. **`dpr={[1, 1.5]}`** caps Retina pixel ratio. Big GPU win.
4. **TTS chunked per sentence** — first chunk fires when a sentence ends in the LLM stream, so audio starts before the LLM finishes.
5. **`ffmpeg silenceremove`** trims dead air before Whisper. Faster, fewer false negatives.
6. **VAD `vad_filter=False`** in faster-whisper — Whisper's built-in VAD silently drops real speech. Keep off. Client-side VAD (`AnalyserNode`) handles silence detection upstream.

---

## Known Issues & Recovery

### "No speech detected" after macOS restart
macOS resets browser mic permissions. Fix:
1. **System Settings → Privacy & Security → Microphone** → enable browser
2. Browser URL bar 🔒 → Microphone → Allow
3. App auto-shows the gate dialog when permission state is `denied`

### "Failed to fetch" / API unreachable
```bash
curl http://localhost:8000/api/status
# if dead:
pkill -f "uvicorn|vite|freellmapi" 2>/dev/null
cd /Users/dev/Jarvis && ./start.sh
```

### LLM stops responding
FreeLLMAPI provider keys may have expired. Open **http://localhost:5173** (FreeLLMAPI dashboard) → refresh free-tier keys.

### Audio chunks land out of order
Shouldn't happen — server emits sequentially with `idx`. If it does, check `JARVIS_TTS_MODEL` is `eleven_flash_v2_5` (newer flash models stream more reliably than turbo).

---

## Things Left To Do

- [ ] **Wake word** ("Hey Jarvis") — currently requires SPACE / tap
- [ ] **Settings panel** — change voice, model, personality from UI (config.py is ready for this)
- [ ] **Mobile layout** — panels overlap on small screens
- [ ] **Markdown handling** — strip code blocks before TTS, show them in convo panel
- [ ] **Multi-modal** — drop an image/file in to discuss it
- [ ] **Ambient mode** — always-listening, wake-word gated
- [ ] **Voice clones** — Dev-trained voice for Jarvis

---

## Quick Diagnostics

```bash
# Are all services up?
curl http://localhost:8000/api/status
curl -o /dev/null -w "UI: %{http_code}\n" http://localhost:5200
curl -o /dev/null -w "LLM: %{http_code}\n" http://localhost:3001/v1/models

# Test the streaming endpoint directly
curl -sN -X POST http://localhost:8000/api/chat/stream \
  -H 'Content-Type: application/json' \
  -d '{"transcript":"Quick check, Jarvis."}'

# Inspect memory
curl -s http://localhost:8000/api/history | python -m json.tool

# Watch live API logs
tail -f /Users/dev/Jarvis/logs/api.log

# Nuclear restart
pkill -f "uvicorn|vite|freellmapi" 2>/dev/null
cd /Users/dev/Jarvis && ./start.sh
```

---

## Key Files Cheat Sheet

- **Persona / model / voice** → `config.py`
- **Memory layer** → `db.py`
- **Streaming + sentence chunking** → `server.py` (`split_chunks`, `chat_stream`)
- **VAD + audio queue + SSE consumer** → `jarvis-ui/src/App.jsx` (`startRecording`, `runChatStream`, `makeAudioQueue`)
- **HUD theme** → `jarvis-ui/src/index.css`
