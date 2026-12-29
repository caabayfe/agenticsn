# 0090. The console runs in the background, one per person

- Status: Proposed
- Date: 2026-12-29
- Requirements: G1, ASR-08
- Amends: 0071 (decision 4: how the console is started, found again and stopped)
- Relates to: 0012 (kinds), 0038 (install plans), 0079 (an install left alone), 0082 (point 6)

## Context

ADR-0082, point 6, wants a set-up that goes on when the page or the terminal closes, and left how
the program is started, stopped and found again to a decision of its own. Measured on 2026-12-29
with 2.41.2, on macOS:

- closing the page: the install goes on;
- closing the terminal: the system ends the console, and the install with it.

People who do not use a terminal close it. A second `snagentic ui` also started a second console,
though ADR-0071 says there is one per person.

## Decision

1. **`snagentic ui` starts the console as a process of its own and returns.** It is this same
   program, in its own session, so closing the terminal does not reach it. It keeps the
   environment it was started with, credentials included, because it is the same program doing the
   same work. Every other program snagentic starts still gets none. `--foreground` keeps it in the
   terminal, as before; there, closing the terminal now ends what it runs cleanly.
2. **One console per person.** While it runs, it is written down in `console.json`, beside the
   person's settings, readable by them only. A second `snagentic ui` opens the page of the one that
   runs, in the workspace that terminal is in, and on the install that is going on there. A file
   left behind by a restart is recognized, because nothing answers, and replaced.
3. **The page's token still never leaves memory.** `console.json` holds the console's address and a
   key of its own. The key allows three things: ask what is running, open the page, and stop. The
   console opens the browser itself, so no terminal, and no agent in one, is ever given the
   address of a console that runs. The key goes in a header no web page can send to it, and `Host`
   is checked as for the page.
4. **It stops** with `snagentic ui --stop`, which cancels what it runs, waits for its current step
   and names it; by itself after 12 hours in which nobody used it and nothing ran; and when an
   upgrade left an older version running and `snagentic ui` finds it idle. It is never replaced
   while it works.
5. **The system's own notification** says that a run of a minute or more is done, that it stopped
   and needs the person, or that it waits for a password. It names the command and the instance,
   and nothing the run answered.
6. **`snagentic ui --shortcut`** puts a shortcut on the person's desktop, so a terminal is needed
   once.

## Consequences

- An install no longer depends on a window somebody may close. It still depends on the computer:
  shut down or out of battery, it stops, and continues when it is run again (ADR-0038).
- A process stays after the command returns. That is new for snagentic, and the command says so.
- On Windows a program without a terminal shows a window for each command it starts, unless told
  not to. Every spawn in the product now says so, and a test checks it.
- **Not checked yet:** the notification and the shortcut on a person's Windows or Linux desktop.
  Automated tests cover how each is called, and make the shortcut on Windows.
- Connecting a new instance also goes on in the background, but the page opened again shows the
  list of instances, not the steps. Only an install is found again.

## Alternatives

- **The page's token in the file.** One mechanism fewer. But every program that reads the file
  could then drive the page, and a backup would hold it.
- **A service the system starts (launchd, a Windows service, systemd).** It survives a restart,
  but needs an install step for each system and runs when nobody wants it.
- **Signals to stop it.** Windows has none that let a program end cleanly.
- **Telling people to leave the terminal open.** It is what the guide said, and what they missed.
