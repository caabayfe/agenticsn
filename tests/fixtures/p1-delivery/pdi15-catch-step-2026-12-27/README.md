# A flow with a Try and a Catch, captured on pdi15, 2026-12-27

The ITSM pack's flow *ACC problem: fix change failed*, published on a development instance (Brazil)
from Fluent source built with SDK 4.15.0. Flow definition only: no business record and no
credential. The pushing account is normalized to `admin`; physical IDs are kept.

It records one thing: the build writes a Catch with no inputs, and publication adds its two
optional ones: `__status__` (Error Status), a complex object whose `code` and `message` are
empty, and `enabled`, on.

The files are those of `pdi15-on-call-flow-2026-11-24`: `built.json`, `capture.xml`, `native.json`
and `references.json`. See ADR-0050 and
`packages/cli/test/adapters/fluent/catch-step-capture.test.ts`.
