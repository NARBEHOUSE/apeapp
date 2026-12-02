# Exec plans

An exec plan is the working document for one large change. It is written before the work starts and kept current while the work happens, so the reasons, the dead ends, and the state of the work live in the repository instead of in someone's head or a chat session.

Commit messages in this repo already record what changed and what users saw. A plan records what a commit cannot: why this approach was chosen, what was ruled out, what turned up along the way, and what was left for later.

The idea is OpenAI's "ExecPlan" convention ([Using PLANS.md for multi-hour problem solving](https://developers.openai.com/cookbook/articles/codex_exec_plans)), cut down to fit a small project.

## When to write one

Write a plan when any of these is true:

- The change will take more than one working session or more than one pull request.
- It changes stored data or a serialized format: IndexedDB stores, `fitos-*` localStorage keys, backup files, Drive sync payloads, or coach shares.
- It restructures how something works: a refactor across several files, a new dependency, or a change to sync or sign-in.
- Someone will later ask "why was it done this way?" and the code will not answer.

A bug fix or small feature that fits in one commit does not need a plan. The commit message is the record.

## How to use one

1. Copy `TEMPLATE.md` to `docs/plan/YYYY-MM-DD-short-name.md`. The date is the local date the plan was started.
2. Fill in Purpose, Context, Plan, and Validation before changing code. If the change needs a decision from the maintainer, write the question into the plan and get the answer first.
3. While working, update Progress, Surprises and discoveries, and the Decision log in the same commits as the code they describe. Do not reconstruct them at the end.
4. When the work ends, fill in Outcome and set the status.
5. The plan ships in the same pull request as the code. A change split across several pull requests updates the same plan in each one.

## Rules

- **Self-contained.** Someone with only this repository and the plan can pick the work up. Name files by their full path from the repo root, define any term a newcomer would not know, and restate anything needed from a conversation or an external page instead of pointing to it.
- **Ends in behavior someone can see.** Purpose and Validation say what a user can do afterwards and how to check it: which screen, which steps, what appears. "The code compiles" is not an outcome.
- **Honest progress.** Progress shows what is done and what is not, including half-finished steps. If the work changes direction, rewrite the Plan section and record why in the Decision log.
- **Evidence for discoveries.** A discovery says what was observed and how: a command and its output, a file and line, or steps to reproduce.
- **No private data.** No API keys, tokens, real user records, or anything from `MF exports/`.
- **Frozen after merge.** Once the last pull request merges, the plan is a record. After that, only its status and links to follow-up work change. Where a plan and the code disagree, the code is right.

## Statuses

| Status | Meaning |
|---|---|
| Draft | Being written; no code changed yet |
| In progress | Work has started |
| Shipped | Merged; the plan is now a frozen record |
| Abandoned | Stopped before shipping; Outcome says why |

An abandoned plan stays in the folder. Knowing what was tried and dropped is part of the record.
