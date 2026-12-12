# 0065. A scheduled job's delete carries the field the platform's loader reads

- Status: Accepted (product owner, 2026-12-05: narrow exception to ADR-0038 section 8)
- Date: 2026-12-05
- Requirements: G1
- Amends: 0038 section 8 ("snagentic never patches the SDK's output"), for this one case
- Relates to: 0030 item 5 (push already stamps the head of each loaded record), 0031 item 7
  (deletion is explicit), 0050 (unfinished deliveries), 0060 (records the load cannot change)

## Context

The itsm pack retired two on-demand setup jobs (`sysauto_script`) with `Now.del`. Its install on
pdi15 stopped at the load with HTTP 500: *Cannot invoke "String.equals(Object)" because the return
value of "com.glide.util.XMLUtil.getChildTextByTagName(org.w3c.dom.Element, String)" is null*. The
node log showed the load deleting the first job and its trigger, then ending. The load is not
transactional: the job was gone, the delete was not in the update set, and the delivery was left
unfinished.

A spike on pdi15 (2026-12-05, throwaway jobs in update sets set to ignore) deleted an existing
global `sysauto_script` each way:

| Delete | Result |
|---|---|
| `fluent/load`, file as the SDK builds it (`sys_id`, `sys_scope`, `sys_update_name`) | 500; job deleted; delete **not** captured |
| the same plus `sys_class_name`, or `run_type`, or `name` | 500, the same |
| the same plus `active` (`true` or `false`) | 200; job and its trigger deleted; delete captured in the target update set |
| Table API `DELETE`, update set current | 204; deleted; **not** captured |

A delete of a job that no longer exists loads with a warning, which is why the pack's earlier job
retirements never met it.

## Decision

1. **Push gives the delete of a scheduled job the field `active`** (`false`) when the SDK's built
   delete lacks it, for `sysauto` and every table named `sysauto_*`. The value is not read back and
   says nothing about the deleted job: the spike showed either value works.
2. **Nothing else in the SDK's output changes.** Any other delete loads as built, and a delete that
   already gives `active` is left as it is.
3. **It is reported to ServiceNow** as an SDK or platform defect, and removed once a fixed SDK or
   release no longer needs it (the code names this ADR).

## Consequences

- A pack can retire a scheduled job that exists on the instance: the delete is applied and
  captured, so it promotes.
- One more exception to "never patch the SDK's output", beside the head stamp of ADR-0030; it is
  confined to a single function with its own tests and the spike's evidence.
- Instances where the defect already struck lack the delete in their update set. The install that
  met it on pdi15 is recorded in the pack PR (#288).

## Alternatives considered

- **Never delete scheduled jobs with `Now.del`; ship them inactive instead:** retired jobs would
  stay on every instance as inactive records, against the retired manifest's rule that what the
  pack removed stays removed.
- **Delete them through the Table API:** not captured in the update set, so promotion would bring
  the job back.
- **Report and wait:** every install retiring an existing job would need a manual delete, which is
  not captured either.
