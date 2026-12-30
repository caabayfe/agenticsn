import { sha256Hex } from "../../../kernel/sha256";

// The sys_id a pack's load gives the record it creates from a row: what tells it from a client's.
export const anchorOf = (pack: string, module: string, entity: string, key: string): string =>
  sha256Hex(["anchor", pack, module, entity, key].join("/")).slice(0, 32);
