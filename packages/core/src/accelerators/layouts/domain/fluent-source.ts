// How the source an install generates for a layout is written: one Record() per record.

export const FLUENT_HEADER = "import { Record } from '@servicenow/sdk/core'";

export const quote = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

// `data` is the record's fields, as an object literal.
export const fluentRecord = (sysId: string, table: string, data: string): readonly string[] => [
  "Record({",
  `    $id: '${sysId}',`,
  `    table: '${table}',`,
  `    data: ${data},`,
  "})",
  "",
];
