"""
Jarvis — Python Backend
─────────────────────────────────────────────────────────
Voice input  : faster-whisper  (local, offline)
LLM brain    : FreeLLMAPI      (OpenAI-compatible proxy)
Voice output : ElevenLabs      (realistic TTS)

Usage:
  source venv/bin/activate
  python main.py

Press ENTER to speak, Ctrl+C to quit.
─────────────────────────────────────────────────────────
"""

import os
import io
import time
import tempfile
import threading
import numpy as np
import sounddevice as sd
from dotenv import load_dotenv
from openai import OpenAI
from faster_whisper import WhisperModel
from elevenlabs.client import ElevenLabs
from elevenlabs import play

load_dotenv()

# ── Config ────────────────────────────────────────────────────────────────────

SAMPLE_RATE     = 16000
RECORD_SECONDS  = 5          # max seconds to record per turn
WHISPER_MODEL   = "base"     # tiny | base | small | medium
JARVIS_VOICE_ID = os.getenv("JARVIS_VOICE_ID", "onwK4e9ZLuTAKqWW03F9")  # ElevenLabs "Daniel"

SYSTEM_PROMPT = """You are J.A.R.V.I.S. — Just A Rather Very Intelligent System.
You are Tony Stark's personal AI assistant: highly intelligent, witty, concise, and loyal.
Keep responses short (2-4 sentences) unless a detailed answer is genuinely needed.
Address the user as "sir" occasionally. Speak naturally — your responses will be read aloud."""

# ── Clients ───────────────────────────────────────────────────────────────────

llm = OpenAI(
    base_url=os.getenv("FREELLMAPI_BASE_URL", "http://localhost:3001/v1"),
    api_key=os.getenv("FREELLMAPI_KEY", "no-key-set"),
)

tts = ElevenLabs(api_key=os.getenv("ELEVENLABS_API_KEY"))

print("Loading Whisper model... ", end="", flush=True)
stt = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
print("ready.")

# ── Conversation history ──────────────────────────────────────────────────────

history = [{"role": "system", "content": SYSTEM_PROMPT}]

# ── Helpers ───────────────────────────────────────────────────────────────────

def record_audio(seconds: int = RECORD_SECONDS) -> np.ndarray:
    """Record microphone input and return as numpy array."""
    print(f"  🎙  Recording for {seconds}s... (speak now)")
    audio = sd.rec(
        int(seconds * SAMPLE_RATE),
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="float32",
    )
    sd.wait()
    return audio.flatten()


def transcribe(audio: np.ndarray) -> str:
    """Transcribe audio array to text using faster-whisper."""
    segments, _ = stt.transcribe(audio, beam_size=5, language="en")
    text = " ".join(seg.text.strip() for seg in segments).strip()
    return text


def think(user_text: str) -> str:
    """Send user text to FreeLLMAPI and get Jarvis's response."""
    history.append({"role": "user", "content": user_text})
    response = llm.chat.completions.create(
        model="auto",          # FreeLLMAPI auto-selects best available model
        messages=history,
        max_tokens=300,
        temperature=0.7,
    )
    reply = response.choices[0].message.content.strip()
    history.append({"role": "assistant", "content": reply})
    return reply


def speak(text: str):
    """Convert text to speech via ElevenLabs and play it."""
    audio_stream = tts.text_to_speech.convert(
        voice_id=JARVIS_VOICE_ID,
        text=text,
        model_id="eleven_turbo_v2",
        output_format="mp3_44100_128",
    )
    # Collect stream into bytes
    audio_bytes = b"".join(audio_stream)
    play(audio_bytes)


def print_banner():
    print("""
  ╔══════════════════════════════════════════╗
  ║   J . A . R . V . I . S .               ║
  ║   Just A Rather Very Intelligent System  ║
  ╚══════════════════════════════════════════╝
    """)


# ── Main loop ─────────────────────────────────────────────────────────────────

def main():
    print_banner()
    print("  Press ENTER to speak  |  Ctrl+C to quit\n")

    while True:
        try:
            input("  [ STANDBY ] Press ENTER to speak...")

            # 1. Record
            audio = record_audio()

            # 2. Transcribe
            print("  ◈  Transcribing...", end=" ", flush=True)
            user_text = transcribe(audio)
            if not user_text:
                print("(nothing heard, try again)")
                continue
            print(f"\n  You: {user_text}")

            # 3. Think
            print("  ◈  Thinking...", end=" ", flush=True)
            reply = think(user_text)
            print(f"\n  Jarvis: {reply}\n")

            # 4. Speak
            speak(reply)

        except KeyboardInterrupt:
            print("\n\n  Jarvis offline. Goodbye, sir.")
            break
        except Exception as e:
            print(f"\n  [ERROR] {e}")
            continue


if __name__ == "__main__":
    main()
