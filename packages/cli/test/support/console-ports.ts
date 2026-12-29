import type { ConsoleRecord } from "../../src/console/control";
import type { ConsoleRecords } from "../../src/console/open-console";

// Where a console is written down, in memory.
export function memoryRecords(held: ConsoleRecord | null = null): ConsoleRecords {
  let record = held;
  return {
    read: async () => record,
    claim: async (next) => {
      if (record !== null) return false;
      record = next;
      return true;
    },
    drop: async (gone) => {
      if (record?.key === gone.key) record = null;
    },
  };
}
