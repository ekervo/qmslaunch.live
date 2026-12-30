#!/usr/bin/env bash
# Sequential lint + typecheck with a hard per-step timeout.
#
# Both steps always run, one after the other, so a single invocation reports lint AND type errors.
# A starved step fails after 150 seconds with a clear message instead of hanging. GNU timeout is used when
# it exists; on machines without it (stock macOS) the steps run unbounded.

set -u

STEP_TIMEOUT_SECONDS=150
fail=0

if command -v timeout > /dev/null 2>&1; then
  HAVE_TIMEOUT=1
else
  HAVE_TIMEOUT=0
fi

run_step() {
  step_name="$1"
  shift
  step_start=$(date +%s)
  if [ "${HAVE_TIMEOUT}" -eq 1 ]; then
    timeout --signal=TERM --kill-after=10 "${STEP_TIMEOUT_SECONDS}" "$@"
  else
    "$@"
  fi
  step_exit=$?
  step_elapsed=$(( $(date +%s) - step_start ))
  # 124 is timeout's TERM path; 137 is SIGKILL, which is also what the kernel
  # OOM killer produces, so only call 137 a timeout when the clock agrees.
  if [ "${HAVE_TIMEOUT}" -eq 1 ] && { [ "${step_exit}" -eq 124 ] || { [ "${step_exit}" -eq 137 ] && [ "${step_elapsed}" -ge "${STEP_TIMEOUT_SECONDS}" ]; }; }; then
    echo "check: ${step_name} timed out after ${STEP_TIMEOUT_SECONDS}s." >&2
    echo "check: the machine is likely busy with another heavy process (forge build, bun install, dev server restart)." >&2
    echo "check: wait for background work to finish, then re-run: bun run check" >&2
    fail=1
  elif [ "${step_exit}" -eq 137 ]; then
    echo "check: ${step_name} was killed (exit 137) after ${step_elapsed}s — likely out of memory. Stop other heavy processes and re-run: bun run check" >&2
    fail=1
  elif [ "${step_exit}" -ne 0 ]; then
    fail=1
  fi
}

run_step lint bun run lint
run_step typecheck bun run typecheck

exit "${fail}"
