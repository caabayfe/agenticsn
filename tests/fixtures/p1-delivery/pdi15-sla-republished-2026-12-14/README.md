Recorded on development pdi15 (Brazil), 2026-12-14, SDK 4.15.0, during an approved accelerator
install (plan 4711f41fb0574b5c). ACC SLA warnings, flow 3ad20e12b1523d5738e3e890f3a625ff, was
loaded again over the version published on 2026-11-19: SDK 4.15.0 builds the flow differently
from 4.14, so an unchanged source was delivered again. The push stopped with "its trigger could
not be checked against a native definition".

`built.xml` is the SDK 4.15.0 build of the unchanged workspace. `capture.xml` is the flow's
captured update, read through the Table API, with the capturing user's name replaced by `admin`.
`native-contract.json` holds the native SLA Task trigger's outputs and schema and the steps'
optional parameters, read from pdi15 with the queries of `capture-trigger-contracts.ts`.
Metadata only; no credentials or business records.

What differs from the first publication (pdi12-sla-trigger-2026-11-15): the new snapshot's input
keeps the native schema `FDcdbd0dc2…` (record 81bd0dc2…) instead of a copy made for the
snapshot, and the capture names that one native record once for each input that uses it, twice.
The capture must agree. A native schema that differs from the instance's definition in either
capture of it, two different records under its name, its deletion, or a schema nothing uses
must still fail.
