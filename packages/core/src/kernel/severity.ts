// How serious a rule and a finding are: only a block finding stops a delivery (ADR-0006).
export type Severity = "block" | "warn" | "info";
