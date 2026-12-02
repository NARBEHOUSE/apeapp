# What changes, in a few words

- **Status:** Draft
- **Started:** YYYY-MM-DD
- **Pull requests:** none yet

Replace the guidance under each heading with your own text. See `docs/plan/README.md` for the rules.

## Purpose

What a user or maintainer can do after this change that they cannot do now, and why it is worth doing. Two or three sentences.

## Context

How the affected part works today, for a reader who has never seen it. Name the files by full path from the repo root and say what each one does. Define any term a newcomer would not know. State the constraints the change must respect.

## Plan

The edits in the order they will be made, in prose: which file, what changes in it, and why that order. Say what is deliberately left out.

## Data safety

Keep this section only if the change touches stored data or a serialized format; otherwise delete it.

- **What is stored or changed:** the store, key, or field, and its shape.
- **Lifecycle paths:** the decision for each of types, create/read/update/delete, profile filtering, backup export and import, Drive gather and restore, coach share, clear-profile, and clear-all.
- **Existing data:** what happens to records, backups, and sync payloads written before this change.
- **Undo:** how to back the change out, and what data would be lost by doing so.

## Validation

How to prove it works. Give the commands with the directory to run them from and the result to expect. Give the browser steps: which screen, what to do, what should appear. Include the failure cases worth checking, such as offline, a second profile, or an old backup.

## Progress

One line per step, with the date it was finished. Split a half-done step into what is done and what remains.

- [ ] Step not started
- [x] (YYYY-MM-DD) Step finished

## Surprises and discoveries

Anything that was not expected: a bug found on the way, behavior that differed from the docs, a constraint nobody knew about.

- **Observed:** what happened.
  **Evidence:** the command and output, file and line, or steps that show it.

## Decision log

Every choice between real alternatives, recorded when it is made.

- **Decision:** what was chosen.
  **Why:** the reason.
  **Ruled out:** the alternatives and why not.
  **Date, who:** YYYY-MM-DD, name.

## Outcome

Filled in when the work ends. What shipped, how it compares with Purpose, what was left undone, and any follow-up work with links.
