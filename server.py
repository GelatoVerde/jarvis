"""
Jarvis — Web API Server (streaming edition)
────────────────────────────────────────────────────────
POST /api/transcribe   — audio blob → { transcript }
POST /api/chat/stream  — { transcript } → SSE stream of:
                           {type:"token",  text}
                           {type:"audio",  b64, idx, text}
                           {type:"done"}
GET  /api/history       — { messages: [...] }
POST /api/history/clear — wipe persistent memory
GET  /api/status        — health
────────────────────────────────────────────────────────
"""

import os
import re
import json
import base64
import asyncio
import logging
import tempfile
import subprocess
from typing import AsyncIterator, List, Dict

from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel
from openai import OpenAI
from faster_whisper import WhisperModel

# Conditional imports based on TTS engine
try:
    import edge_tts
except ImportError:
    edge_tts = None

try:
    from elevenlabs.client import ElevenLabs
except ImportError:
    ElevenLabs = None

import config
import db
import mic
import tools
import sysmon
import wakeword
import reminders
import learning
import briefing

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("jarvis")

# ── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(title="Jarvis API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Clients ───────────────────────────────────────────────────────────────────
llm = OpenAI(base_url=config.LLM_BASE_URL, api_key=config.LLM_API_KEY)

# TTS client (Edge TTS is default — free, no key needed)
tts_elevenlabs = None
if config.TTS_ENGINE == "elevenlabs" and ElevenLabs and config.ELEVENLABS_API_KEY:
    tts_elevenlabs = ElevenLabs(api_key=config.ELEVENLABS_API_KEY)
    log.info("TTS engine: ElevenLabs")
else:
    if edge_tts is None:
        log.error("edge-tts not installed! Run: pip install edge-tts")
    else:
        log.info("TTS engine: Edge TTS (voice: %s)", config.TTS_VOICE)

log.info("Loading Whisper model (%s, %s, %s)...", config.STT_MODEL, config.STT_DEVICE, config.STT_COMPUTE_TYPE)
stt = WhisperModel(config.STT_MODEL, device=config.STT_DEVICE, compute_type=config.STT_COMPUTE_TYPE)
log.info("Whisper ready.")
sysmon.set_service_status("whisper", "ONLINE")
sysmon.log_event("WHISPER ENGINE LOADED")

db.init_db()
learning.init_learning_db()
_stats = db.stats()
_lstats = learning.stats()
log.info("Memory loaded: %d messages, %d summaries", _stats["messages"], _stats["summaries"])
log.info("Knowledge: %d facts, %d preferences, %d patterns", _lstats["facts"], _lstats["preferences"], _lstats["patterns"])
sysmon.set_service_status("freellm", "ONLINE")
sysmon.set_service_status("tts", "ONLINE")
sysmon.log_event("ALL SYSTEMS INITIALIZED")

# ── Wake word state (activated via API) ───────────────────────────────────────
_wake_word_triggered = []  # queue of wake word activations
_wake_lock = __import__('threading').Lock()


def _on_wake(command: str):
    """Called by wake word detector when 'Hey Jarvis' is heard."""
    with _wake_lock:
        _wake_word_triggered.append({"command": command, "ts": __import__('time').time()})
    sysmon.log_event(f"WAKE WORD: {command or '(listening)'}")
    log.info("Wake word triggered: %r", command)


def _on_reminder(message: str):
    """Called when a reminder fires."""
    sysmon.log_event(f"REMINDER: {message}")
    log.info("Reminder fired: %s", message)
    # Store as a pending notification for the frontend to pick up
    with _wake_lock:
        _wake_word_triggered.append({"command": f"Reminder: {message}", "ts": __import__('time').time()})


# Start reminders system
reminders.start(_on_reminder)
# NOTE: Wake word uses Whisper which isn't thread-safe.
# It's started on-demand via API only when the user isn't actively recording.
# Don't auto-start here.

# ── Memory ────────────────────────────────────────────────────────────────────

def build_messages(latest_user_text: str) -> List[Dict[str, str]]:
    """Compose system prompt + tools + learned knowledge + summary + recent turns + new user input."""
    system_content = config.SYSTEM_PROMPT + tools.get_tools_prompt() + learning.get_knowledge_prompt()
    msgs: List[Dict[str, str]] = [{"role": "system", "content": system_content}]
    summary, _ = db.latest_summary()
    if summary:
        msgs.append({
            "role": "system",
            "content": f"Memory of earlier conversation:\n{summary}",
        })
    for m in db.recent_messages(config.MEMORY_RECENT_TURNS):
        msgs.append({"role": m["role"], "content": m["content"]})
    msgs.append({"role": "user", "content": latest_user_text})
    return msgs


def maybe_summarize() -> None:
    """If unsummarized history is too long, compress the older half."""
    summary, last_covered = db.latest_summary()
    new_msgs = db.messages_since(last_covered)
    if len(new_msgs) < config.MEMORY_SUMMARIZE_THRESHOLD:
        return
    # Compress everything except the last KEEP_AFTER_SUMMARY messages.
    to_compress = new_msgs[: -config.MEMORY_KEEP_AFTER_SUMMARY] if config.MEMORY_KEEP_AFTER_SUMMARY else new_msgs
    if not to_compress:
        return
    transcript = "\n".join(f"{m['role'].upper()}: {m['content']}" for m in to_compress)
    prior = f"Prior memory:\n{summary}\n\n" if summary else ""
    try:
        resp = llm.chat.completions.create(
            model=config.LLM_MODEL,
            messages=[
                {"role": "system", "content": config.SUMMARIZER_PROMPT},
                {"role": "user", "content": prior + "Conversation to compress:\n" + transcript},
            ],
            max_tokens=400,
            temperature=0.3,
        )
        new_summary = resp.choices[0].message.content.strip()
        db.add_summary(new_summary, to_compress[-1]["id"])
        log.info("Memory summarized through message id=%d", to_compress[-1]["id"])
    except Exception as e:
        log.warning("Summarization failed (non-fatal): %s", e)


# ── Sentence chunker ──────────────────────────────────────────────────────────
# Streams TTS at natural breakpoints so audio starts ASAP.
_SENTENCE_END = re.compile(r"([.!?…]+[\"')\]]?)(\s+|$)")
_MIN_CHUNK_CHARS = 24  # don't ship a one-word fragment

def split_chunks(buffer: str) -> tuple[list[str], str]:
    """Split buffer at sentence boundaries. Returns (ready_chunks, leftover)."""
    chunks: list[str] = []
    last = 0
    for m in _SENTENCE_END.finditer(buffer):
        end = m.end()
        candidate = buffer[last:end].strip()
        if len(candidate) >= _MIN_CHUNK_CHARS:
            chunks.append(candidate)
            last = end
    return chunks, buffer[last:]


# ── Audio utilities ───────────────────────────────────────────────────────────

def transcribe_blob(audio_bytes: bytes) -> str:
    if len(audio_bytes) < 1000:
        raise HTTPException(status_code=400, detail="No audio captured — speak clearly into the mic")

    with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name
    wav_path = tmp_path.replace(".webm", ".wav")
    try:
        # Step 1: Convert WebM → WAV
        result = subprocess.run(
            ['ffmpeg', '-y', '-i', tmp_path, '-ar', '16000', '-ac', '1', wav_path],
            capture_output=True,
        )
        if result.returncode != 0:
            log.error("ffmpeg failed: %s", result.stderr.decode()[:300])
            raise HTTPException(status_code=500, detail="Audio conversion failed")

        # Step 2: Trim silence from start and end (generous -30dB threshold)
        trimmed_path = wav_path.replace(".wav", "_trimmed.wav")
        trim_result = subprocess.run(
            [
                'ffmpeg', '-y', '-i', wav_path,
                '-af', 'silenceremove=start_periods=1:start_duration=0.05:start_threshold=-30dB,'
                       'areverse,silenceremove=start_periods=1:start_duration=0.05:start_threshold=-30dB,areverse',
                trimmed_path,
            ],
            capture_output=True,
        )
        # If trimming worked and produced a non-empty file, use it. Otherwise fall back to untrimmed.
        if trim_result.returncode == 0 and os.path.exists(trimmed_path) and os.path.getsize(trimmed_path) > 1000:
            os.unlink(wav_path)
            wav_path = trimmed_path
        else:
            # Trimming failed or produced empty file — use original WAV
            try: os.unlink(trimmed_path)
            except FileNotFoundError: pass

        wav_size = os.path.getsize(wav_path)
        log.info("WAV converted: %d bytes (from %d byte WebM)", wav_size, len(audio_bytes))

        segments, info = stt.transcribe(
            wav_path,
            language="en",
            beam_size=5,
            vad_filter=False,
            condition_on_previous_text=False,
        )
        transcript = " ".join(s.text.strip() for s in segments).strip()
        log.info("Whisper lang=%s (%.0f%%) → %r", info.language, info.language_probability * 100, transcript)
        if not transcript:
            raise HTTPException(status_code=400, detail="No speech detected")
        return transcript
    finally:
        for p in (tmp_path, wav_path, tmp_path.replace(".webm", "_trimmed.wav")):
            try: os.unlink(p)
            except FileNotFoundError: pass


def tts_to_base64(text: str) -> str:
    """Synthesize one chunk and return base64 MP3."""
    if tts_elevenlabs:
        # ElevenLabs path
        stream = tts_elevenlabs.text_to_speech.convert(
            voice_id=config.TTS_VOICE_ID,
            text=text,
            model_id=config.TTS_MODEL_ID,
            output_format=config.TTS_OUTPUT_FORMAT,
        )
        return base64.b64encode(b"".join(stream)).decode()
    else:
        # Edge TTS path (free)
        import asyncio as _asyncio

        async def _synth():
            communicate = edge_tts.Communicate(text, config.TTS_VOICE, rate=config.TTS_RATE)
            audio_bytes = b""
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    audio_bytes += chunk["data"]
            return audio_bytes

        # Run the async Edge TTS in a new event loop (we're in a thread)
        try:
            loop = _asyncio.get_event_loop()
            if loop.is_running():
                # We're in a thread executor, create a new loop
                new_loop = _asyncio.new_event_loop()
                try:
                    audio_bytes = new_loop.run_until_complete(_synth())
                finally:
                    new_loop.close()
            else:
                audio_bytes = loop.run_until_complete(_synth())
        except RuntimeError:
            new_loop = _asyncio.new_event_loop()
            try:
                audio_bytes = new_loop.run_until_complete(_synth())
            finally:
                new_loop.close()

        return base64.b64encode(audio_bytes).decode()


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/api/status")
def status():
    return {
        "status": "online",
        "message": "Jarvis is ready, sir.",
        "mic_available": mic.is_available(),
        **db.stats(),
    }


@app.get("/api/mic/devices")
def mic_devices():
    """List available input devices."""
    return {"devices": mic.list_devices(), "available": mic.is_available()}


@app.post("/api/mic/start")
def mic_start():
    """Start server-side mic recording. Pauses wake word if active."""
    if not mic.is_available():
        raise HTTPException(status_code=500, detail="sounddevice not available")
    # Pause wake word so it doesn't hold the mic
    was_wakeword_active = wakeword.is_active()
    if was_wakeword_active:
        wakeword.stop()
        import time; time.sleep(0.2)  # give the stream time to release
    ok = mic.start_recording()
    if not ok:
        # Restart wake word if we stopped it
        if was_wakeword_active:
            wakeword.start(_on_wake)
        raise HTTPException(status_code=500, detail="Failed to start recording")
    return {"recording": True}


@app.post("/api/mic/stop")
def mic_stop():
    """Stop recording, transcribe, then resume wake word."""
    wav_bytes = mic.stop_recording()
    if not wav_bytes or len(wav_bytes) < 1000:
        # Resume wake word before returning error
        if not wakeword.is_active():
            wakeword.start(_on_wake)
        raise HTTPException(status_code=400, detail="No audio captured")

    # Write WAV to temp file for Whisper
    import tempfile
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp.write(wav_bytes)
        wav_path = tmp.name

    try:
        wav_size = os.path.getsize(wav_path)
        log.info("Server mic WAV: %d bytes", wav_size)

        segments, info = stt.transcribe(
            wav_path,
            language="en",
            beam_size=5,
            vad_filter=False,
            condition_on_previous_text=False,
        )
        transcript = " ".join(s.text.strip() for s in segments).strip()
        log.info("Whisper (server mic) lang=%s (%.0f%%) → %r", info.language, info.language_probability * 100, transcript)
        if not transcript:
            raise HTTPException(status_code=400, detail="No speech detected")
        return {"transcript": transcript}
    finally:
        try: os.unlink(wav_path)
        except FileNotFoundError: pass
        # Resume wake word listening
        if not wakeword.is_active():
            wakeword.start(_on_wake)


@app.get("/api/mic/level")
def mic_level():
    """Get current mic input level for visualization."""
    return {"level": mic.get_level(), "recording": mic.is_recording()}


@app.post("/api/wakeword/start")
def wakeword_start():
    """Start always-listening wake word detection."""
    if mic.is_recording():
        return {"active": False, "reason": "mic in use"}
    ok = wakeword.start(_on_wake)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to start wake word detection (install: pip install openwakeword)")
    sysmon.log_event("WAKE WORD DETECTION: ACTIVE")
    return {"active": True}


@app.post("/api/wakeword/stop")
def wakeword_stop():
    """Stop wake word detection."""
    wakeword.stop()
    sysmon.log_event("WAKE WORD DETECTION: STOPPED")
    return {"active": False}


@app.get("/api/wakeword/status")
def wakeword_status():
    """Check if wake word is active and if there are pending activations."""
    with _wake_lock:
        pending = list(_wake_word_triggered)
        _wake_word_triggered.clear()
    return {
        "active": wakeword.is_active(),
        "pending": pending,
    }


@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    audio_bytes = await audio.read()
    log.info("audio received: %d bytes", len(audio_bytes))
    transcript = transcribe_blob(audio_bytes)
    sysmon.log_event(f"TRANSCRIBED: {transcript[:60]}")
    return {"transcript": transcript}


@app.get("/api/system")
def system_stats():
    """Real system metrics, service health, timings, and event log."""
    return {
        "stats": sysmon.get_system_stats(),
        "services": sysmon.get_service_status(),
        "timings": sysmon.get_timings(),
        "events": sysmon.get_events(12),
    }


class ChatStreamReq(BaseModel):
    transcript: str


@app.post("/api/chat/stream")
async def chat_stream(req: ChatStreamReq):
    """
    Server-Sent Events stream:
      event payloads (each prefixed with 'data: ' and followed by \\n\\n):
        {"type":"token","text":"..."}              ← incremental LLM text
        {"type":"audio","idx":0,"text":"...","b64":"..."}  ← MP3 sentence chunk
        {"type":"done","reply":"full text"}        ← finished
        {"type":"error","message":"..."}
    """
    user_text = req.transcript.strip()
    if not user_text:
        raise HTTPException(status_code=400, detail="empty transcript")

    db.add_message("user", user_text)
    messages = build_messages(user_text)

    async def event_gen() -> AsyncIterator[str]:
        full_reply_parts: list[str] = []
        buffer = ""
        chunk_idx = 0
        loop = asyncio.get_running_loop()

        async def synth_and_emit(text: str) -> str:
            nonlocal chunk_idx
            try:
                b64 = await loop.run_in_executor(None, tts_to_base64, text)
            except Exception as e:
                log.warning("TTS chunk failed: %s", e)
                return ""
            payload = json.dumps({"type": "audio", "idx": chunk_idx, "text": text, "b64": b64})
            chunk_idx += 1
            return f"data: {payload}\n\n"

        try:
            # First LLM call
            stream = llm.chat.completions.create(
                model=config.LLM_MODEL,
                messages=messages,
                max_tokens=config.LLM_MAX_TOKENS,
                temperature=config.LLM_TEMPERATURE,
                stream=True,
            )

            for event in stream:
                delta = ""
                try:
                    delta = event.choices[0].delta.content or ""
                except (AttributeError, IndexError):
                    delta = ""
                if not delta:
                    continue

                full_reply_parts.append(delta)
                buffer += delta
                yield f"data: {json.dumps({'type': 'token', 'text': delta})}\n\n"

                ready, buffer = split_chunks(buffer)
                for chunk_text in ready:
                    audio_event = await synth_and_emit(chunk_text)
                    if audio_event:
                        yield audio_event

            # Check if the LLM wants to use a tool
            full_first_reply = "".join(full_reply_parts).strip()
            tool_call = tools.extract_tool_call(full_first_reply)

            if tool_call:
                # Execute the tool
                log.info("Tool call detected: %s", tool_call)
                yield f"data: {json.dumps({'type': 'token', 'text': ' [searching...] '})}\n\n"
                tool_result = await loop.run_in_executor(None, tools.execute_tool, tool_call)

                # Re-query LLM with tool results for a natural spoken response
                followup_messages = messages + [
                    {"role": "assistant", "content": full_first_reply},
                    {"role": "user", "content": f"[Tool result for {tool_call.get('tool', '')}]:\n{tool_result}\n\nNow give a natural spoken summary of this information. Be concise — 2-4 sentences. No markdown."},
                ]

                # Reset for second pass
                full_reply_parts = []
                buffer = ""

                stream2 = llm.chat.completions.create(
                    model=config.LLM_MODEL,
                    messages=followup_messages,
                    max_tokens=config.LLM_MAX_TOKENS,
                    temperature=config.LLM_TEMPERATURE,
                    stream=True,
                )

                for event in stream2:
                    delta = ""
                    try:
                        delta = event.choices[0].delta.content or ""
                    except (AttributeError, IndexError):
                        delta = ""
                    if not delta:
                        continue
                    full_reply_parts.append(delta)
                    buffer += delta
                    yield f"data: {json.dumps({'type': 'token', 'text': delta})}\n\n"

                    ready, buffer = split_chunks(buffer)
                    for chunk_text in ready:
                        audio_event = await synth_and_emit(chunk_text)
                        if audio_event:
                            yield audio_event

            # Flush remaining buffer
            tail = buffer.strip()
            if tail:
                audio_event = await synth_and_emit(tail)
                if audio_event:
                    yield audio_event

            full_reply = "".join(full_reply_parts).strip()
            if full_reply:
                db.add_message("assistant", full_reply)
                # Background: summarize if needed + extract knowledge
                def _post_conversation():
                    maybe_summarize()
                    # Extract facts/preferences/patterns from this exchange
                    recent = db.recent_messages(6)
                    learning.extract_from_conversation(recent, llm, config.LLM_MODEL)
                loop.run_in_executor(None, _post_conversation)

            yield f"data: {json.dumps({'type': 'done', 'reply': full_reply})}\n\n"
            log.info("Jarvis: %s", full_reply[:160])

        except Exception as e:
            log.exception("chat stream failed")
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # disable proxy buffering
        },
    )


@app.get("/api/history")
def get_history(limit: int = 50):
    s = db.stats()
    return {
        "messages": db.recent_messages(limit),
        "messages_count": s["messages"],
        "summaries": s["summaries"],
    }


@app.get("/api/knowledge")
def get_knowledge():
    """See what Jarvis has learned about you."""
    return {
        "facts": learning.get_facts(50),
        "preferences": learning.get_preferences(),
        "patterns": learning.get_patterns(1),
        "stats": learning.stats(),
    }


@app.get("/api/briefing")
def get_briefing():
    """Get the daily briefing data."""
    return {
        "should_brief": briefing.should_auto_brief(),
        "briefing": briefing.generate_briefing() if briefing.should_auto_brief() else None,
    }


@app.post("/api/history/clear")
def clear_history():
    db.clear_history()
    return {"ok": True, "message": "Memory cleared. I won't take it personally."}


# ── Backwards compat: old /api/chat endpoint (non-streaming) ──────────────────
@app.post("/api/chat")
async def chat_legacy(audio: UploadFile = File(...)):
    """Kept for compatibility. Prefer /api/transcribe + /api/chat/stream."""
    audio_bytes = await audio.read()
    transcript = transcribe_blob(audio_bytes)
    db.add_message("user", transcript)
    messages = build_messages(transcript)

    resp = llm.chat.completions.create(
        model=config.LLM_MODEL,
        messages=messages,
        max_tokens=config.LLM_MAX_TOKENS,
        temperature=config.LLM_TEMPERATURE,
    )
    reply = resp.choices[0].message.content.strip()
    db.add_message("assistant", reply)
    maybe_summarize()
    audio_b64 = tts_to_base64(reply)
    return {"transcript": transcript, "response": reply, "audio_b64": audio_b64}
