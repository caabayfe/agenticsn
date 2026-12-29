import { rm } from "node:fs/promises";

// Removes a test's temporary folder, retrying a removal that Windows refuses while a handle is
// closing.
export async function removeTestTree(base: string): Promise<void> {
  await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
