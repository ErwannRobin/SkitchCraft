#!/usr/bin/env bash
# Runs bubblewrap without the seccomp filter that flatpak gives it. scripts/flatpak.sh uses it (FLATPAK_BWRAP) when the
# x86_64 build is emulated (Docker on an Apple silicon Mac): the emulator (Rosetta, QEMU) cannot load an x86_64 seccomp
# filter, and bwrap fails with "prctl(PR_SET_SECCOMP): Invalid argument". The filter only blocks some system calls in
# the build sandbox, which runs our own build commands.
#
# flatpak passes most arguments in a file descriptor (--args FD, NUL-separated): they are read here, then the
# --seccomp FD and --add-seccomp-fd FD options are dropped.
set -euo pipefail

bwrap=${SC_REAL_BWRAP:-bwrap}
args=()
while [ $# -gt 0 ]; do
  case $1 in
    --args)
      while IFS= read -r -d '' arg; do args+=("$arg"); done <&"$2"
      shift 2 ;;
    *) args+=("$1"); shift ;;
  esac
done

out=()
i=0
while [ $i -lt ${#args[@]} ]; do
  case ${args[$i]} in
    --seccomp | --add-seccomp-fd) i=$((i + 2)) ;;
    *) out+=("${args[$i]}"); i=$((i + 1)) ;;
  esac
done
exec "$bwrap" "${out[@]}"
