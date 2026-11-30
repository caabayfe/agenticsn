import { sha256Hex } from "./sha256";

// sys_update_set.name holds 80 characters, and the platform cuts a longer name as it stores it:
// a cut name is never found again by the name it was sent with, and two names that differ only
// past the cut would share an update set. A longer name is shortened here instead, ending in a
// hash of the full name.
export const UPDATE_SET_NAME_LIMIT = 80;
const HASH_LENGTH = 8;

export function fitUpdateSetName(name: string, limit = UPDATE_SET_NAME_LIMIT): string {
  if (name.length <= limit) return name;
  const tail = ` ~${sha256Hex(name).slice(0, HASH_LENGTH)}`;
  return `${name.slice(0, limit - tail.length)}${tail}`;
}
