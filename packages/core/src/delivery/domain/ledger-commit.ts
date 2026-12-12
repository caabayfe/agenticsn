// The subject of the commit a push makes of the ledgers it wrote: the point where the instance
// holds everything the source held, which the install reads back to find source not delivered yet.
export const pushLedgerSubject = (planId: string, instance: string) =>
  `chore(snagentic): ledger after push ${planId} to ${instance}`;
