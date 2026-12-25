# OpenJarvis Orb · Linux desktop edition

> [!WARNING]
> **Experimental — performance optimization is still in progress.** At fullscreen the animated rings can use a full CPU core. Low VRAM may cause stuttering or desktop capture failures. Click **Hide orb** to reduce load. Tested locally on Nobara Linux with KDE and an RTX 3090.

Based on [OpenJarvis](https://github.com/open-jarvis/OpenJarvis). Credit goes to the OpenJarvis team and contributors. See the [original license](https://github.com/open-jarvis/OpenJarvis/blob/3bc26e6ecc0f74b7c1219700566c06150f0dc733/LICENSE) and [upstream documentation](https://github.com/open-jarvis/OpenJarvis#readme). This customization adds progressive text reveal, blue typography and a per-message thinking budget.

### Orb design credit

The visual reference for the animated rings was [strangedeev/jarvis](https://github.com/strangedeev/jarvis), specifically [OrbScene.jsx](https://github.com/strangedeev/jarvis/blob/main/jarvis-ui/src/OrbScene.jsx). Credit for the original orb design goes to **strangedeev**. This repository implements the effect in SVG for OpenJarvis. The original React Three Fiber scene remains in [jarvis-ui](../jarvis-ui/src/OrbScene.jsx).

## Backend compatibility

The orb and text effects work independently of the inference engine. The launcher expects a local OpenAI-compatible llama-server on port 8080. LlamAmpere is the tested backend for the custom ATX model with its separate PLE shard and DFlash2 draft. Stock llama.cpp has not been tested with these files.

### Standard llama.cpp (experimental)

Use a regular single-file GGUF supported by your installed llama.cpp build. After step 3 below, start these commands in separate terminals instead of using the default launcher command:

```bash
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 --alias local-gguf
OJ_MODEL=local-gguf OJ_KEY_FILE=/dev/null ~/.local/bin/openjarvis-desktop
```

Select local-gguf in the app. Stop any previous server on the same ports before switching. For authenticated servers supply your own key file path. The reasoning slider targets only the tested Qwen4 alias and requires support for thinking_budget_tokens. Other aliases use the backend defaults.

## Linux installation (x86_64)

1. Check out this branch. Install GCC, Python 3 with venv, curl, systemd user services, WebKitGTK 4.1 and uv. Use a clean profile. The installer expects an unused `~/.local/opt/openjarvis` directory and writes `jarvis` and `openjarvis-desktop` in `~/.local/bin`. Back up existing launchers first.
2. Start LlamAmpere on 127.0.0.1:8080 with model ID `qwen4-35b-a3b-atx` and a local key at `~/.local/share/llamampere/server.key`. Keep your key private. Other models require adapting the identifiers in the launcher, UI and backend.
3. Download the Linux x86_64 AppImage from [OpenJarvis Desktop releases](https://github.com/open-jarvis/OpenJarvis/releases). Set APPIMAGE to its actual path. Run from the repository root without sudo.

```bash
APPIMAGE="$HOME/Downloads/OpenJarvis_1.0.5_amd64.AppImage"
bash openjarvis-orb/desktop-orb/install.sh
chmod +x "$APPIMAGE"
work=$(mktemp -d)
(cd "$work" && "$APPIMAGE" --appimage-extract)
install -m755 "$work/squashfs-root/usr/bin/openjarvis-desktop" ~/.local/opt/openjarvis/
~/.local/bin/openjarvis-desktop
```

4. Select OpenAI-compatible server, enter `http://127.0.0.1:8000/v1` and select the model above. Send a short question. The slider sets `thinking_budget_tokens` per message. Max still respects context and request limits.

The launcher loads a WebKitGTK extension via LD_PRELOAD. Compatibility depends on the desktop DOM and library versions. Launch the installed binary directly from ~/.local/opt/openjarvis to bypass the visual extension. The installation procedure still needs a clean-machine test.
