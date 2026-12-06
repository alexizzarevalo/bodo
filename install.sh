#!/bin/sh
# Bodo installer — https://usebodo.com
# Usage:
#   curl -fsSL https://usebodo.com/install | sh
#   curl -fsSL https://raw.githubusercontent.com/brijr/bodo/main/install.sh | sh
#
# Optional environment variables:
#   BODO_REPO         GitHub owner/repo (default: brijr/bodo)
#   BODO_REF          Git branch, tag, or commit (default: main)
#   BODO_INSTALL_DIR  Install directory (default: $HOME/.bodo/src)
#   BODO_BIN_DIR      Directory for the `bodo` shim (default: auto-detected on PATH)
#   BODO_SOURCE_URL   Override git clone URL (useful for local/mirror testing)

set -eu

REPO="${BODO_REPO:-brijr/bodo}"
REF="${BODO_REF:-main}"
INSTALL_DIR="${BODO_INSTALL_DIR:-$HOME/.bodo/src}"
SOURCE_URL="${BODO_SOURCE_URL:-https://github.com/$REPO.git}"

if [ -t 1 ]; then
  BOLD="$(printf '\033[1m')"
  DIM="$(printf '\033[2m')"
  GREEN="$(printf '\033[32m')"
  YELLOW="$(printf '\033[33m')"
  RED="$(printf '\033[31m')"
  RESET="$(printf '\033[0m')"
else
  BOLD=""
  DIM=""
  GREEN=""
  YELLOW=""
  RED=""
  RESET=""
fi

say() {
  printf '%s\n' "$*"
}

step() {
  printf '%s==>%s %s\n' "$BOLD" "$RESET" "$*"
}

fail() {
  printf '%sError:%s %s\n' "$RED" "$RESET" "$*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

in_path() {
  case ":${PATH:-}:" in
    *":$1:"*) return 0 ;;
    *) return 1 ;;
  esac
}

find_bun() {
  if command -v bun >/dev/null 2>&1; then
    command -v bun
    return 0
  fi
  if [ -x "$HOME/.bun/bin/bun" ]; then
    printf '%s\n' "$HOME/.bun/bin/bun"
    return 0
  fi
  return 1
}

choose_bin_dir() {
  if [ -n "${BODO_BIN_DIR:-}" ]; then
    printf '%s\n' "$BODO_BIN_DIR"
    return
  fi
  if in_path "$HOME/.local/bin"; then
    printf '%s\n' "$HOME/.local/bin"
    return
  fi
  if in_path "$HOME/.bun/bin"; then
    printf '%s\n' "$HOME/.bun/bin"
    return
  fi
  if [ -d "$HOME/.bun/bin" ]; then
    printf '%s\n' "$HOME/.bun/bin"
    return
  fi
  printf '%s\n' "$HOME/.local/bin"
}

download_source() {
  parent_dir="$(dirname "$INSTALL_DIR")"
  mkdir -p "$parent_dir"

  if command -v git >/dev/null 2>&1; then
    if [ -d "$INSTALL_DIR/.git" ]; then
      step "Updating Bodo in $INSTALL_DIR ($REF)..."
      git -C "$INSTALL_DIR" remote set-url origin "$SOURCE_URL" >/dev/null 2>&1 || true
      git -C "$INSTALL_DIR" fetch --depth 1 origin "$REF" --quiet
      git -C "$INSTALL_DIR" checkout --force --quiet FETCH_HEAD
      return
    fi

    tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/bodo-install.XXXXXX")"
    trap 'rm -rf "$tmp_dir"' EXIT
    step "Cloning Bodo ($REPO@$REF)..."
    if ! git clone --depth 1 --branch "$REF" --quiet "$SOURCE_URL" "$tmp_dir/src" 2>/dev/null; then
      git clone --depth 1 --quiet "$SOURCE_URL" "$tmp_dir/src"
      git -C "$tmp_dir/src" fetch --depth 1 origin "$REF" --quiet
      git -C "$tmp_dir/src" checkout --force --quiet FETCH_HEAD
    fi
    rm -rf "$INSTALL_DIR"
    mv "$tmp_dir/src" "$INSTALL_DIR"
    rm -rf "$tmp_dir"
    trap - EXIT
    return
  fi

  need_cmd curl
  need_cmd tar
  tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/bodo-install.XXXXXX")"
  trap 'rm -rf "$tmp_dir"' EXIT
  tarball_url="https://github.com/$REPO/archive/$REF.tar.gz"
  step "Downloading Bodo ($REPO@$REF)..."
  curl -fsSL "$tarball_url" | tar -xz -C "$tmp_dir"
  extracted="$(find "$tmp_dir" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [ -n "$extracted" ] || fail "Failed to unpack Bodo archive."
  rm -rf "$INSTALL_DIR"
  mv "$extracted" "$INSTALL_DIR"
  rm -rf "$tmp_dir"
  trap - EXIT
}

main() {
  os="$(uname -s 2>/dev/null || echo unknown)"
  case "$os" in
    Darwin|Linux) ;;
    *) fail "Unsupported OS: $os (Bodo supports macOS and Linux)." ;;
  esac

  if BUN_BIN="$(find_bun)"; then
    step "Using Bun at $BUN_BIN"
  else
    need_cmd curl
    step "Bun not found — installing Bun..."
    curl -fsSL https://bun.sh/install | bash
    BUN_BIN="$(find_bun)" || fail "Bun installed, but could not find the bun binary."
  fi

  download_source

  step "Installing dependencies..."
  (
    cd "$INSTALL_DIR"
    "$BUN_BIN" install --frozen-lockfile >/dev/null 2>&1 || "$BUN_BIN" install
  )

  step "Building web UI..."
  (
    cd "$INSTALL_DIR"
    "$BUN_BIN" run build:web
  )

  BIN_DIR="$(choose_bin_dir)"
  mkdir -p "$BIN_DIR"
  SHIM="$BIN_DIR/bodo"

  cat >"$SHIM" <<EOF
#!/bin/sh
if [ -x "$BUN_BIN" ]; then
  exec "$BUN_BIN" run "$INSTALL_DIR/bin/bodo.ts" "\$@"
fi
exec bun run "$INSTALL_DIR/bin/bodo.ts" "\$@"
EOF
  chmod +x "$SHIM"

  say ""
  printf '%s✓ Bodo installed%s %s(%s)%s\n' "$GREEN$BOLD" "$RESET" "$DIM" "$SHIM" "$RESET"

  existing="$(command -v bodo 2>/dev/null || true)"
  if ! in_path "$BIN_DIR"; then
    say ""
    printf '%sNote:%s %s is not in your PATH yet. Add this to your shell profile:\n' "$YELLOW" "$RESET" "$BIN_DIR"
    say "  export PATH=\"$BIN_DIR:\$PATH\""
  elif [ -n "$existing" ] && [ "$existing" != "$SHIM" ]; then
    say ""
    printf '%sNote:%s Another `bodo` exists earlier on PATH: %s\n' "$YELLOW" "$RESET" "$existing"
  fi

  say ""
  say "Next steps:"
  say "  bodo up                  ${DIM}# Start the hub on this machine${RESET}"
  say "  bodo join <hub-url>      ${DIM}# Or mirror T3 from another tailnet machine${RESET}"
  say ""
}

main "$@"
