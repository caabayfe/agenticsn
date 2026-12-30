import { readFile, writeFile } from "node:fs/promises";
import type { WorkshopTools } from "../../registry/workshop-tools";

const codeOf = (error: unknown): unknown =>
  error instanceof Error && "code" in error ? error.code : undefined;

// Files that are not text, such as an Excel workbook.
export const binaryFiles: WorkshopTools["binary"] = {
  async read(path) {
    try {
      return new Uint8Array(await readFile(path));
    } catch (error) {
      if (codeOf(error) === "ENOENT") return null;
      throw error;
    }
  },
  async create(path, content) {
    try {
      await writeFile(path, content, { flag: "wx" });
      return "created";
    } catch (error) {
      if (codeOf(error) === "EEXIST") return "exists";
      throw error;
    }
  },
};
