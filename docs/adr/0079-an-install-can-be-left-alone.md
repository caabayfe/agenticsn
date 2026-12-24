# 0079. An install can be left alone

- Status: Proposed (2026-12-22; the product owner approved building it and trying it on pdi18.
  The pace being gentle by default on a developer instance is this ADR's proposal)
- Date: 2026-12-22
- Requirements: G1, ASR-03, ASR-08, ASR-16
- Amends: 0038 (a stopped install is resumed by the person), 0071 (what a reload of the page
  keeps), 0077 (what the panel shows for a large install)
- Relates to: 0016 and 0053 (instance load), 0059 (licences), 0076 (saved settings), 0078
- Evidence, 2026-12-21 and 22 (`specs/017-local-console/phase-4-full-install.md`):
  - all that `itsm` 0.26.0 can put on a developer instance is 52 modules and 11 plugins, and takes
    hours; the page showed one button and 52 rows, with the plugins under them and no time;
  - developer instances went offline under whole installs. The practice since is to rest between
    modules, longer after a plugin, and to check that the instance answers;
  - the owner's computer sleeps after one minute idle, on mains power too;
  - an install stops with a reason written for a developer.

## Decision

1. **An install has a pace.** `--pace gentle` rests 60 s between modules and 5 min after a plugin
   or a store application. When the instance stops answering, it asks once a minute, for up to
   30 min, and then goes on by itself. `--pace steady` does neither, as before. Without the
   option the pace is gentle on a developer instance (`devNNNNN.service-now.com`) and steady on
   any other.
2. **Going on by itself is the resume a person would ask for**: the same plan id, planned and
   checked again. It happens only when the instance did not answer, or when a component's own
   progress can be read. Anything the instance or snagentic refused waits for the person.
3. **The computer is kept awake while an install runs**, with the system's own command
   (`caffeinate`, `systemd-inhibit`), which ends when snagentic does. Where there is none, as on
   Windows, the run says so.
4. **The plan says about how long it takes**, as a range, from the modules this instance has
   finished before. The run says how many modules are done and about how long is left. Neither is
   part of the plan's id.
5. **A stop says what it means and what to do**, in one place (`install-stop.ts`), for every
   interface. It is read from the error's code or from the reasons snagentic writes. What it
   does not know, it does not explain; the step's own detail is always there.
6. **The console installs the whole accelerator from one button**: every module the instance can
   take of those its profiles hold, never a demo module. One that no profile holds, such as the
   pack's test harness, is installed by name. The panel shows the totals first and folds the modules by process.
   It opens on the accelerator used before on the instance.
7. **A reload finds the running install again.** The page's address keeps the run's id beside the
   workspace, and the run's stream opens with what the run was asked, so the page finds it from
   its first second, before any step is reported. The console still keeps nothing on disk.

## Consequences

- `accelerator install --confirm` on a developer instance now takes longer unless `--pace steady`
  is given: about an hour more for 52 modules, and 5 min for each plugin.
- An install can wait up to 30 min for an instance that is gone before it says so.
- The licences are still ticked one by one: the pack does not say which includes which.
- Closing a laptop's lid still puts it to sleep, and so does an empty battery (pdi18, 2026-12-24:
  13 hours). The page says to keep it plugged in. The hours asleep are not counted as work: the
  steps are timed by how long the computer was awake.
- A stop is always said, even where git cannot commit the report, as while a merge is open.

## Alternatives considered

- **Rests everywhere.** A client's development instance does not need them.
- **Going on after any stop.** It would repeat what the instance refused.
- **The page deciding when to continue.** A closed page would then stop the install.
