#!/usr/bin/env bash
# Fetch spike target repos: GNU sed (official tarball), cJSON (git), and
# tabulate (pure-Python portability target for 3a-3).
# Locked core-subset definition: GNU sed = sed.c, edit.c, compile.c; cJSON = all .c files.
set -euo pipefail

SPIKE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGETS_DIR="$SPIKE_DIR/targets"
mkdir -p "$TARGETS_DIR"

# GNU sed (sed-latest.tar.xz is 404 on ftp.gnu.org; pin the current release)
SED_VERSION="4.10"
if [[ ! -d "$TARGETS_DIR/sed" ]]; then
  tmp="$(mktemp -d)"
  echo "downloading sed ${SED_VERSION} tarball..."
  curl -fL --retry 2 -o "$tmp/sed.tar.xz" "https://ftp.gnu.org/gnu/sed/sed-${SED_VERSION}.tar.xz"
  tar -xJf "$tmp/sed.tar.xz" -C "$tmp"
  # tarball contains a versioned dir like sed-4.9
  inner="$(find "$tmp" -maxdepth 1 -mindepth 1 -type d | head -1)"
  mv "$inner" "$TARGETS_DIR/sed"
  rm -rf "$tmp"
  echo "sed extracted to $TARGETS_DIR/sed"
else
  echo "sed already present, skipping download"
fi

# cJSON
if [[ ! -d "$TARGETS_DIR/cjson" ]]; then
  git clone --depth 1 https://github.com/DaveGamble/cJSON.git "$TARGETS_DIR/cjson"
  echo "cjson cloned to $TARGETS_DIR/cjson"
else
  echo "cjson already present, skipping clone"
fi

# tabulate (pure-Python portability target for 3a-3)
# GitHub git/https egress is blocked in this environment, so vendor via the
# PyPI sdist instead (owner-approved swap). Version + sha256 pinned.
TABULATE_VERSION="0.10.0"
TABULATE_SHA256="e2cfde8f79420f6deeffdeda9aaec3b6bc5abce947655d17ac662b126e48a60d"
TABULATE_URL="https://files.pythonhosted.org/packages/46/58/8c37dea7bbf769b20d58e7ace7e5edfe65b849442b00ffcdd56be88697c6/tabulate-${TABULATE_VERSION}.tar.gz"
if [[ ! -d "$TARGETS_DIR/tabulate" ]]; then
  tmp="$(mktemp -d)"
  echo "downloading tabulate ${TABULATE_VERSION} sdist from PyPI..."
  curl -fL --retry 2 -o "$tmp/tabulate.tar.gz" "$TABULATE_URL"
  echo "${TABULATE_SHA256}  $tmp/tabulate.tar.gz" | sha256sum -c -
  tar -xzf "$tmp/tabulate.tar.gz" -C "$tmp"
  mv "$tmp/tabulate-${TABULATE_VERSION}" "$TARGETS_DIR/tabulate"
  rm -rf "$tmp"
  echo "tabulate extracted to $TARGETS_DIR/tabulate"
else
  echo "tabulate already present, skipping download"
fi