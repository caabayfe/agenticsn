import { asList, attribute, child, type Node } from "./xml-node";

// Excel keeps a day as a number, and only the cell's format says that it is one.

const BUILT_IN = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);

// A format that shows a year or a day; what is quoted, escaped or in brackets is not part of it.
const showsDay = (format: string): boolean =>
  /[yd]/i.test(format.replaceAll(/"[^"]*"|\\.|\[[^\]]*\]/g, ""));

// The cell styles, by their place, whose number is a day.
export function dateStyles(styles: Node): ReadonlySet<number> {
  const own = new Set(
    asList(child(styles, "numFmts")["numFmt"])
      .filter((format) => showsDay(attribute(format, "formatCode")))
      .map((format) => Number(attribute(format, "numFmtId"))),
  );
  return new Set(
    asList(child(styles, "cellXfs")["xf"]).flatMap((style, at) => {
      const id = Number(attribute(style, "numFmtId"));
      return BUILT_IN.has(id) || own.has(id) ? [at] : [];
    }),
  );
}

const DAY = 86_400_000;

// The day as the lists ask for it: 2027-05-01. Null for a number no calendar has.
export function dayOf(serial: number, from1904: boolean): string | null {
  const first = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  if (!(serial >= 1 && serial < 2_958_466)) return null;
  return new Date(first + Math.floor(serial) * DAY).toISOString().slice(0, 10);
}
