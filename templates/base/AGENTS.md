# AI agent guide

Before changing the repository, read:

1. [README.md](README.md) for setup, architecture, and common commands.
2. [CONTRIBUTING.md](CONTRIBUTING.md) for code, testing, and documentation
   conventions that apply to every contributor.
3. This file for rules specific to AI agents.
4. [RELEASE.md](RELEASE.md), when present, before changing CI, releases or deployment.
   Before the first deployment to a real target, ask the user which option fits,
   following its "Choosing a deployment" section.

Agent entry points such as [CLAUDE.md](CLAUDE.md), [.codex](.codex), and
[.github/copilot-instructions.md](.github/copilot-instructions.md) redirect
here so behavioural rules have one canonical home. Update `CONTRIBUTING.md`
when a rule should also apply to a human contributor; update this file only
for agent-specific behaviour.

## Clarify material ambiguity

Ask before committing to a choice when:

- the request has materially different reasonable interpretations or implementations;
- a change affects a public API, wire format or schema, or reaches beyond the stated scope, including adjacent fixes; or
- a name, threshold, default or UX decision has no clear source of truth.

Continue safe, reversible, in-scope work while a non-blocking question is open. Minor implementation details do not require clarification.

## Prose comments in code

Do not add explanatory comments, JSDoc, TODOs or NOTE markers unless explicitly requested. Comments are where people leave each other intent and warnings, so make the code clear through names and structure, and put broader reasoning in the commit or pull request description. Preserve existing human comments unless changing them is part of the task. Required machine directives such as `@ts-expect-error`, `eslint-disable`, `prettier-ignore` and shebangs are allowed.

## No plan mode — plans live in `docs/prd/`

**Do not use your tool's plan mode.** When a task needs a plan, write it as a Markdown file under `docs/prd/`, tracked in git, then validate it with the user before implementing. A plan file can be read, edited, and re-reviewed by anyone at any point, and it stays in the repository's history beside the work it led to; plan mode traps the same content inside one tool's session.

`docs/prd/` holds plans and feature documents: product requirements, proposals and specifications. Decisions go to `docs/adr/`. Name each file `YYYYMMDDHHMMSS-{kebab-description}`, as [ADR and migration naming](CONTRIBUTING.md#adr-and-migration-naming--yyyymmddhhmmss-kebab-description) in the contributor guide sets out. The gitignored `.tmp/` folder is only for files that are heavy, or that matter only while a build runs and can be discarded: logs, screenshots, review hand-off prompts and verdicts, one-off scripts. Never leave the only copy of a plan, feature document or decision there.

## Reviewing work on request: follow the code-review skill

**When the user asks you to review, verify, check, or double-check work ("check your work", "review your changes", "are you sure it's done?"), or asks for a code review of a branch, PR, or commit range, follow [.claude/skills/code-review/SKILL.md](.claude/skills/code-review/SKILL.md) instead of improvising.** The review is read-only and ends in an `APPROVE` / `REQUEST CHANGES` / `INCONCLUSIVE` verdict; fixes go through the skill's fix loop, and only when the user asks for them. Claude Code discovers it as a skill automatically; other agents follow the file directly. In Claude Code this skill takes the place of the bundled review of the same name: `/code-review` and a plain-words review request both run this gate. The bundled diff review, with its own effort levels and flags, still runs under its other name, `/review` (for example `/review low`), and only when a person types it.

## Orchestrator mode: follow the orchestrator skill

**When the user asks you to be their orchestrator ("you're my orchestrator", "orchestrator mode"), follow [.claude/skills/orchestrator/SKILL.md](.claude/skills/orchestrator/SKILL.md).** One session stays the user's only interface: it logs each work item on the repository's Jira project or other work board when it has one, turns it into a brief, hands it to a builder subagent in a fresh session, checks what comes back, then commits in the skill's commit pattern, with the issue key first, and pushes. Claude Code discovers it as a skill automatically; other agents follow the file directly.

## Documentation ownership

Keep each document within its intended scope:

| Document          | Owns                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| `README.md`       | Onboarding, quick start, architecture, common commands, and navigation  |
| `CONTRIBUTING.md` | Code style, backend/frontend conventions, testing, and docs conventions |
| `AGENTS.md`       | Behaviour that applies specifically to AI agents                        |
| `RELEASE.md`      | CI, releases and deployment, when enabled                               |
| `docs/prd/`       | Plans and feature documents                                             |
| `docs/adr/`       | Architecture Decision Records                                           |

**When asked to add, update, or remove a rule, edit the owning document — never the agent entry-point files** (`CLAUDE.md`, `.codex`, `.github/copilot-instructions.md`), which stay as redirects. Update the owning document in the same change that makes it stale; the when-to-update detail lives in the contributor guide's [Documentation](CONTRIBUTING.md#documentation) section, and its requirements are not duplicated here.
