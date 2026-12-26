// Names a product file exports and no other file uses (ADR-0083, principle 5). A name counts as
// used where any other file writes it outside a line comment, so the check never accuses a used one.
import { join } from "node:path";
import ts from "typescript";

const PRODUCT = ["packages/*/{src,page}/**/*.ts"];
const EVERY = ["packages/*/{src,page,test}/**/*.ts", "scripts/**/*.ts", "tests/**/*.ts"];

function exportedNames(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  return source.statements.flatMap((statement) => {
    const exported =
      ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) return [];
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.flatMap((d) =>
        ts.isIdentifier(d.name) ? [d.name.text] : [],
      );
    }
    const named =
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement);
    return named && statement.name !== undefined ? [statement.name.text] : [];
  });
}

const wordsOf = (text: string) => new Set(text.replace(/\/\/.*$/gm, "").match(/[A-Za-z_]\w*/g));

export function unusedExports(
  product: ReadonlyMap<string, string>,
  every: ReadonlyMap<string, string>,
): string[] {
  const users = new Map<string, number>();
  for (const text of every.values()) {
    for (const word of wordsOf(text)) users.set(word, (users.get(word) ?? 0) + 1);
  }
  // One file writes it: the one that exports it.
  return [...product].flatMap(([path, text]) =>
    exportedNames(path, text)
      .filter((name) => (users.get(name) ?? 0) <= 1)
      .map((name) => `${path}: ${name}`),
  );
}

async function texts(root: string, patterns: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const pattern of patterns) {
    let matched = 0;
    for await (const path of new Bun.Glob(pattern).scan({ cwd: root })) {
      found.set(path.replaceAll("\\", "/"), await Bun.file(join(root, path)).text());
      matched += 1;
    }
    // Files the check cannot see would make every name look unused.
    if (matched === 0) throw new Error(`no file matches ${pattern}`);
  }
  return found;
}

export const productTexts = (root: string): Promise<Map<string, string>> => texts(root, PRODUCT);

export const unusedExportsIn = async (root: string): Promise<string[]> =>
  unusedExports(await productTexts(root), await texts(root, EVERY)).sort();
