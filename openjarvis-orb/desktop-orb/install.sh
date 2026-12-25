#!/bin/bash
set -eu
cd "$(dirname "$0")"
dir="$HOME/.local/opt/openjarvis"
mkdir -p "$HOME/.local/bin"
mkdir -p "$HOME/.local/opt"
mkdir "$dir"
python3 -m venv "$dir/venv"
"$dir/venv/bin/pip" install 'openjarvis[server]==1.0.2'
gcc -shared -fPIC orb.c -o "$dir/orb.so" -ldl
install -m644 orb.js reasoning.py "$dir/"
install -m755 jarvis "$HOME/.local/bin/jarvis"
install -m755 launch "$HOME/.local/bin/openjarvis-desktop"
