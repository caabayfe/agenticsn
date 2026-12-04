import { ts } from "ts-morph";

export interface Repeated {
  readonly property: string;
  // 1-based, in file order.
  readonly lines: readonly number[];
}

// A property set more than once in one object literal (TypeScript's ts1117). A text merge can make
// one without a conflict: each side adds the same property in a different place. ts-morph is the
// SDK's own copy of TypeScript, so the binary carries no second compiler.
export function repeatedProperties(path: string, text: string): readonly Repeated[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const found: Repeated[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) found.push(...inObject(source, node));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function inObject(source: ts.SourceFile, node: ts.ObjectLiteralExpression): Repeated[] {
  const lines = new Map<string, number[]>();
  for (const member of node.properties) {
    // A getter and its setter share a name legally; spreads and computed names have none to compare.
    if (ts.isGetAccessor(member) || ts.isSetAccessor(member) || ts.isSpreadAssignment(member))
      continue;
    const name = member.name;
    if (name === undefined || ts.isComputedPropertyName(name) || ts.isPrivateIdentifier(name))
      continue;
    const line = source.getLineAndCharacterOfPosition(member.getStart(source)).line + 1;
    lines.set(name.text, [...(lines.get(name.text) ?? []), line]);
  }
  return [...lines]
    .filter(([, at]) => at.length > 1)
    .map(([property, at]) => ({ property, lines: at }));
}
