#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════
# know.imbila.ai — Content Assembly Script
# Reads content.toml and clones/copies content repos into
# Hugo's /content/ directory before build.
#
# Usage:  ./scripts/assemble-content.sh [--clean]
# Flags:  --clean   Remove /content/ and re-clone everything
# ══════════════════════════════════════════════════════════════
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CONTENT_DIR="$PROJECT_ROOT/content"
CACHE_DIR="$PROJECT_ROOT/.content-cache"
CONFIG="$PROJECT_ROOT/content.toml"

# Colours for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[content]${NC} $1"; }
warn() { echo -e "${YELLOW}[content]${NC} $1"; }
err()  { echo -e "${RED}[content]${NC} $1" >&2; }

# ── Parse flags ──
CLEAN=false
if [[ "${1:-}" == "--clean" ]]; then
  CLEAN=true
fi

# ── Check dependencies ──
if ! command -v python3 &>/dev/null; then
  err "python3 is required to parse content.toml"
  exit 1
fi

# ── Clean if requested ──
if $CLEAN; then
  log "Cleaning content directory and cache..."
  rm -rf "$CONTENT_DIR" "$CACHE_DIR"
fi

mkdir -p "$CONTENT_DIR" "$CACHE_DIR"

# ── Parse content.toml and process each source ──
# Using python3 since it's available everywhere and can parse TOML (3.11+) or we fall back to a simple parser
python3 - "$CONFIG" "$CACHE_DIR" "$CONTENT_DIR" << 'PYEOF'
import sys, os, subprocess, json

config_path = sys.argv[1]
cache_dir   = sys.argv[2]
content_dir = sys.argv[3]

# Simple TOML parser for our specific format (avoids tomllib dependency for Python <3.11)
def parse_content_toml(path):
    sources = []
    current = None
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line == '[[source]]':
                if current:
                    sources.append(current)
                current = {}
            elif current is not None and '=' in line and not line.startswith('#'):
                key, val = line.split('=', 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if val == 'true':
                    val = True
                elif val == 'false':
                    val = False
                current[key] = val
    if current:
        sources.append(current)
    return sources

sources = parse_content_toml(config_path)

for src in sources:
    name    = src.get('name', 'unknown')
    repo    = src.get('repo', '')
    branch  = src.get('branch', 'main')
    path    = src.get('path', '/').strip('/')
    target  = src.get('target', '/').strip('/')
    enabled = src.get('enabled', True)

    if not enabled:
        print(f"  ⏭  {name} (disabled)")
        continue

    if not repo:
        print(f"  ✗  {name} — no repo URL")
        continue

    clone_dir = os.path.join(cache_dir, name)
    target_dir = os.path.join(content_dir, target) if target else content_dir

    # Clone or pull
    if os.path.isdir(os.path.join(clone_dir, '.git')):
        print(f"  ↻  {name} — pulling latest...")
        subprocess.run(['git', '-C', clone_dir, 'fetch', 'origin', branch], check=True, capture_output=True)
        subprocess.run(['git', '-C', clone_dir, 'reset', '--hard', f'origin/{branch}'], check=True, capture_output=True)
    else:
        print(f"  ⬇  {name} — cloning {repo}...")
        subprocess.run(['git', 'clone', '--depth', '1', '--branch', branch, repo, clone_dir], check=True, capture_output=True)

    # Copy content from source path to target
    source_path = os.path.join(clone_dir, path) if path else clone_dir
    if not os.path.isdir(source_path):
        print(f"  ✗  {name} — source path '{path}' not found in repo")
        continue

    os.makedirs(target_dir, exist_ok=True)

    # Use rsync if available, otherwise cp
    try:
        subprocess.run(['rsync', '-a', '--delete', f'{source_path}/', f'{target_dir}/'], check=True, capture_output=True)
    except FileNotFoundError:
        subprocess.run(['cp', '-a', f'{source_path}/.', target_dir], check=True, capture_output=True)

    print(f"  ✓  {name} → content/{target or '(root)'}")

print(f"\n  Content assembly complete. {len([s for s in sources if s.get('enabled', True)])} source(s) processed.")
PYEOF

log "Done. Run 'hugo server -D' to preview."
