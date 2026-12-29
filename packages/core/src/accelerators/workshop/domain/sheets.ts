// A sheet of an Excel workbook, as its values: rows of text, the first with the headings.
export interface SheetCells {
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
}

export interface SheetToWrite {
  readonly name: string;
  readonly columns: readonly {
    readonly label: string;
    // In characters; null fits the label.
    readonly width: number | null;
    // Where its drop-down reads its names: a column of a sheet of the same workbook, from its
    // second row. Closed: no other value is right.
    readonly choices: {
      readonly sheet: string;
      readonly column: number;
      readonly closed: boolean;
    } | null;
  }[];
  readonly rows: readonly (readonly string[])[];
}
