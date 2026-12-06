import { setDefaultTimeout } from "bun:test";

// Windows starts a process about ten times slower than macOS, and these tests run dozens of
// real git commands each: on the Windows runner they took 4-5 s and failed Bun's 5 s default
// at random. setDefaultTimeout applies to the calling test file only, so every other test, and
// every test on macOS and Linux, keeps the 5 s default.
export const WINDOWS_GIT_TEST_TIMEOUT_MS = 20_000;

export function allowSlowGitOnWindows(): void {
  if (process.platform === "win32") setDefaultTimeout(WINDOWS_GIT_TEST_TIMEOUT_MS);
}
