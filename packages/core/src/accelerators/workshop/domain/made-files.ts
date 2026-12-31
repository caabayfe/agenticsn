// The folders of files made for an install, by their name: whose they are is their place, and when
// they were made is in it. Pure.

const start = (pack: string): string => `${pack}-install-`;

// `at`: YYYY-MM-DD-HHMMSS.
export const madeName = (pack: string, at: string): string => `${start(pack)}${at}`;

const AT = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})\d{2}$/;

// When the folder was made, as "2027-01-05 09:08"; null for any other folder.
export function madeAt(pack: string, name: string): string | null {
  if (!name.startsWith(start(pack))) return null;
  const [, day, hour, minute] = AT.exec(name.slice(start(pack).length)) ?? [];
  return day === undefined ? null : `${day} ${hour}:${minute}`;
}
