# 0093. A client is shown a process as a story

- Status: Accepted (2026-12-30, by the product owner, on a working example)
- Date: 2026-12-30
- Requirements: G1, ASR-08, ASR-11
- Amends: 0091 (what a session shows, and what is kept of a client)
- Relates to: 0071 (the console decides nothing), 0075 (a module's page), 0092 (five choices)

## Context

The product owner looked at the console as a client would (2026-12-30): the how-tos go into
technicalities too soon for a client to understand the workflow.

- A module's page opens with one plain sentence, then a diagram with names of fields and subflows.
  Its text is the pack's README, written for the platform team.
- A session's *Show* is a table with the names of demo jobs. The consultant has to know the story.
- The instance, the person signed in and folder paths are always on the screen that is shared.
- The questions come after the showing, away from what they change.

## Decision

1. **A session may declare a story** in `workshop.yaml`: a few scenes about people. A scene has who
   and when, one sentence, a short text and a picture. Its words name no module, field or job.
2. **A question is asked inside the scene it changes.** The scene offers a few answers in plain
   words. Each one is an answer the question already takes, a row of its list included. The story
   asks no question of its own, and keeps its answers where the workshop keeps them.
3. **The answer changes the scene.** Times are worked out from the client's own answers: their
   working hours, their targets, their number of days. An answer may also bring other words or
   another picture. The use case works this out, and the page only draws it (0071).
4. **The story uses the client's words**: their name, and what the pack asks for, such as a service
   their people use. They are kept with the answers, and are offered from the client's lists.
5. **A picture is one of six shapes** the page knows how to draw: a form, a route, a clock, a
   ticket, days and an email. The pack fills it with words. It holds no markup and no image.
6. **The client's view has nothing else on the screen**: no navigator, instance, user or path.
   *For you* and *For the architect* are folded under each scene.
7. **It ends with what they decided**: each answer, whether it is ours or theirs, what is to
   settle, and how many questions of the session are left.
8. **A pack is refused** when its story names a question of another session, an answer the question
   does not take, or a word nothing gives.

## Consequences

- The questions a story leaves out are still asked in the list under it. The story is the opening
  of a session, not a second workshop.
- A pack with a story needs the snagentic that reads it, and says so in `requires`.
- A time is worked out from Monday to Friday and the working hours. It does not know the client's
  holidays, and the scene's own words say what it counts.
- `shows` stays: it is what the consultant opens live on the demo instance.

## Alternatives

- **Rewrite the modules' READMEs for clients.** The platform team needs them as they are, and a
  client follows a process, not eighty modules.
- **The narrated films alone.** They show the process as we ship it, and cannot change with an
  answer. They can stand beside a scene later.
- **Slides.** A second place for the questions, and nothing in them is kept.
