# Orchestrator compaction and recovery

An open item stays. The queue index points to its exact brief on disk, so
the session can pick up the work after compaction even if the summary is
incomplete. Completed work stays in the archive.

## Enable recovery

Only the root orchestrator session opts in, on explicit entry to orchestrator
mode. With the default queue directory, run this from the repository root.

```sh
node .claude/skills/orchestrator/compact.mjs enable
```

The command uses `CLAUDE_CODE_SESSION_ID`, or `CODEX_THREAD_ID` when the
Claude session ID is unavailable. It creates a marker for that ID in the
ignored `.tmp/orchestrator/sessions/` directory. The marker is required even
when a queue already exists. On leaving orchestrator mode, run the same command
with `disable` in place of `enable`. Keep the marker between turns and across
process exits so the same session can resume.

Where Claude Code registers the hooks, `PreCompact` points the summary at the
queue, and `SessionStart` supplies recovery directions after compaction or
resume. The hooks read only activation and index file metadata. Queue contents
stay on disk, and the orchestrator still carries out every queue action.
If hooks are unavailable, including in a Codex session without registrations,
open this guide after compaction or resume and follow **Recover the queue**
directly. If the repository names a different queue directory, use manual
recovery with that directory.

## Record open work

- Save the request as soon as it arrives. Give each open item an identifier
  and a row in the index that links to `work/<key>.md`. If the issue is still
  unknown, use a provisional identifier and keep the path when you link it.
  Save the current brief in full, with the request, acceptance criteria,
  constraints and exact wording of later requests, decisions and corrections.
  Keep each pending question as asked. Preserve spelling and line breaks.
  Record new wording on receipt, and write a question before asking it.
- Update the brief before dispatch and whenever the work changes. Keep the
  current brief and any newer instructions the builder has yet to receive in
  the same working file. Keep original wording for instructions still in force
  and make clear which wording a correction replaces. Move obsolete drafts
  and chatter out of the working file. Save shared instructions in `shared.md`
  with the same care and keep the index short enough to scan.
- Before starting a build, check, push, board update or deployment, save the
  pending action and what will identify it. Update the working file and index
  as soon as a handle, outcome or blocker arrives. Keep only current evidence
  needed to continue, such as the builder or job ID, reserved paths, candidate
  tree, check result and pending commit. Log the rest where it belongs.
- Give unresolved pushes, board updates, deployments and decisions their own
  open rows and working files when they outlast the work that created them.
  Carry over the exact instructions and evidence those actions still need.
  Archive the completed item in `done.md` and its log as usual. Keep any brief
  needed for the archive in the item's log and remove its working file once
  the archive and any follow-ups are recorded. Age alone never closes an item.

## Recover the queue

After compaction or resume, re-read the [orchestrator skill](SKILL.md), this
guide and the repository's orchestrator rules before dispatching. Skip startup
and session activation.

When adopting recovery with an existing index, backfill missing working files
for every open item, including parked items, before resuming work. Use the
exact current briefs and user messages on hand and link the files from the
index. Leave archived work alone.

1. Use the latest visible user messages first. Record any wording that has
   just arrived, especially corrections, decisions or a request to stop. If
   compaction interrupted intake and the exact words are available, save them
   now. If a required instruction is missing, hold the affected action and ask
   for the wording again. Keep unrelated work moving. Use confirmed wording
   to settle a decision or restore a quote.
2. Read `index.md`, then `shared.md` if linked, and open the working files for
   items you are continuing. Open parked briefs only when they need attention.
   Read a long index in sections. Keep closed items, old summaries, logs and
   build chatter out of the handoff.
3. Reconcile the open actions with Git and its remote, the board, live builders
   and processes, ongoing checks and deployments. Check the recorded IDs,
   candidate trees and actual outcomes before reusing a check or retrying an
   action. Recover the last run and next due times and check existing timers
   before scheduling them again. If an outcome is uncertain, hold that action
   until you can tell whether it ran.
4. If a file is missing, stale or incomplete, use the available working files,
   exact current source wording and live state to rebuild the affected entries.
   Treat remaining work files as leads until their open status is confirmed.
   Start by checking the names of files under `work/` if the index is missing.
   Check a specific item against the board or archive if its status is unclear.
   Restore the live index without replaying history. If intent or state is still
   uncertain, keep the action open and recover the missing facts before acting.
