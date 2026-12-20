// What a file browser writes into any folder it shows: macOS Finder's view settings, Windows
// Explorer's thumbnails and folder settings. They are the disk's own: never a file of a pack, an
// edit of the mirror, a local change or source waiting to be committed.
const NAMES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

// By name or by path, with either separator. git quotes a listed path that holds a space, so a
// closing quote is not part of the name.
export function isFileBrowserFile(path: string): boolean {
  const plain = path.endsWith('"') ? path.slice(0, -1) : path;
  const name = plain.slice(Math.max(plain.lastIndexOf("/"), plain.lastIndexOf("\\")) + 1);
  return NAMES.has(name.toLowerCase());
}
