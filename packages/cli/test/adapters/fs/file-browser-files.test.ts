import { describe, expect, it } from "bun:test";
import { isFileBrowserFile } from "../../../src/adapters/fs/file-browser-files";

describe("a file browser's own files", () => {
  it("are known by name, at any depth, with either separator and in any case", () => {
    for (const path of [
      ".DS_Store",
      "instances/pdi/metadata/global/.DS_Store",
      "source\\x_app\\Thumbs.db",
      "modules/base/Desktop.ini",
      "THUMBS.DB",
    ]) {
      expect([path, isFileBrowserFile(path)]).toEqual([path, true]);
    }
  });

  it("are known in a path git quoted because it holds a space", () => {
    expect(isFileBrowserFile('"source/my app/.DS_Store"')).toBe(true);
  });

  it("are not a file whose name only contains one of the names, or a folder named like one", () => {
    for (const path of [
      "desktop.ini.md",
      "my.DS_Store",
      "notes-Thumbs.db.yaml",
      ".DS_Store/a.yaml",
    ]) {
      expect([path, isFileBrowserFile(path)]).toEqual([path, false]);
    }
  });
});
