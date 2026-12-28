import { setDefaultTimeout } from "bun:test";

// These tests run dozens of real git commands each, or hold a large mirror. Windows starts a
// process about ten times slower than macOS, and a computer busy with other builds is as slow:
// they took 4-5 s and failed Bun's 5 s default at random on both (2026-12-24: five full runs in
// a row). The limit is there to end a test that hangs, not to measure the computer.
// setDefaultTimeout applies to the calling test file only.
const SLOW_GIT_TIMEOUT_MS = 30_000;

export function allowSlowGit(): void {
  setDefaultTimeout(SLOW_GIT_TIMEOUT_MS);
}
