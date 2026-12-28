// Where accelerator packs come from: the packs embedded in snagentic and those under the
// workspace's pack paths (ADR-0026, ADR-0038).
export interface PackSource {
  // Pack ids, sorted.
  ids(): Promise<readonly string[]>;
  // Every file of the pack, by path in the pack ("modules/<module>/..."); empty when there is no
  // such pack.
  files(id: string): Promise<ReadonlyMap<string, string>>;
  // A pack's YAML document, parsed.
  parse(text: string): unknown;
}

// The instance's tables as the mirror holds them, read without calling the instance (ADR-0026):
// what the install plan checks a module's required fields against (plan gap G13).
export interface SchemaReader {
  // Whether the mirror holds any table yet (false before the first pull).
  ready(): Promise<boolean>;
  // A table's fields, its parents' included; null when the mirror has no such table.
  fieldsOf(table: string): Promise<readonly string[] | null>;
  // Forgets what it read, so the next question reads the mirror again (after a pull).
  refresh(): void;
}

// The modules an instance has, as the install reports committed in the workspace show.
export interface InstalledModules {
  installedModules(pack: string, instance: string): Promise<readonly { readonly module: string }[]>;
}
