// What an install was asked, read back from the console by a page that finds it again (ADR-0079).

import { type InstallInput, USE_CASE } from "./api";
import { isLimit } from "./limits";
import { read } from "./read";

const TEXTS = ["data", "domain", "confirm"] as const;
const LISTS = ["processes", "modules", "licences"] as const;

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string");

// Null for a run that is not an install, or that does not name its accelerator and instance.
export function installAsked(data: string): InstallInput | null {
  let asked: unknown;
  try {
    asked = JSON.parse(data);
  } catch {
    return null;
  }
  const input = read(asked, "input");
  const pack = read(input, "pack");
  const instance = read(input, "instance");
  if (read(asked, "useCase") !== USE_CASE.install) return null;
  if (typeof pack !== "string" || typeof instance !== "string") return null;
  const found: InstallInput = { pack, instance };
  for (const key of TEXTS) {
    const value = read(input, key);
    if (typeof value === "string") found[key] = value;
  }
  for (const key of LISTS) {
    const value = read(input, key);
    if (isTexts(value)) found[key] = value;
  }
  const allow = read(input, "allow");
  if (isTexts(allow)) found.allow = allow.filter(isLimit);
  const pace = read(input, "pace");
  if (pace === "gentle" || pace === "steady") found.pace = pace;
  if (read(input, "demo") === true) found.demo = true;
  if (read(input, "keepApps") === true) found.keepApps = true;
  return found;
}
