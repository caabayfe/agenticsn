// What a plan warns about: it does not stop the install, and the person should know it. The kind is
// what code decides on; the text is only for reading (ADR-0083, principle 4).
type WarningKind =
  // The instance lacks a platform field a module can do without: it installs with less.
  | "missing-field"
  // The pack was not tested on the instance's release.
  | "untested-release"
  // The selection needs licences, and nobody stated which ones the client holds.
  | "licences"
  // An update lets ServiceNow install more applications by itself, which no plan lists (ADR-0088).
  | "own-installs"
  // An application already installed cannot load its demo data any more.
  | "demo-data"
  // Something the pack's author should change; the person who installs has nothing to do.
  | "author-note";

export interface PlanWarning {
  readonly kind: WarningKind;
  readonly text: string;
}

export const warningsOf = (kind: WarningKind, texts: readonly string[]): PlanWarning[] =>
  texts.map((text) => ({ kind, text }));
