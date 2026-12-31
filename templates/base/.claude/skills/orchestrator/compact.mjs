import { lstatSync, mkdirSync, rmdirSync } from "node:fs";

const QUEUE = new URL("../../../.tmp/orchestrator/", import.meta.url);
const SESSIONS = new URL("sessions/", QUEUE);
const INDEX = new URL("index.md", QUEUE);
const INDEX_LIMIT = 8192;
const INPUT_LIMIT = 65536;

const RECOVERY = `Orchestrator queue recovery. Paths are relative to the repository root.
Re-read .claude/skills/orchestrator/SKILL.md, .claude/skills/orchestrator/compaction.md and the repository's orchestrator rules before dispatching.
Skip startup and session activation. Read .tmp/orchestrator/index.md.
Load shared constraints and the exact working briefs for continuing items. Open parked briefs only when needed.
Record newer user instructions verbatim before proceeding. Honour a new request to stop. Hold affected work if a required instruction is missing.
Reconcile Git, the board, builders, checks and timers before any side effects. Keep closed items, logs and build chatter out of the handoff.`;

const SUMMARY = `Keep the recovery directions below and any new user instructions or pending questions that have yet to reach disk. Preserve that wording verbatim when available, including any request to stop. Omit closed work, build chatter and briefs already on disk.`;

function sessionMarker(session_id) {
    if (
        typeof session_id !== "string" ||
        session_id.length > 128 ||
        !/^[A-Za-z0-9]/u.test(session_id) ||
        /[^A-Za-z0-9_-]/u.test(session_id)
    ) {
        return undefined;
    }
    return new URL(session_id, SESSIONS);
}

function setSession(command) {
    let session_id =
        process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID;
    let marker = sessionMarker(session_id);
    if (!marker) {
        throw new Error(
            "No valid session ID is available. Use manual recovery.",
        );
    }
    if (command === "enable") {
        mkdirSync(marker, { recursive: true, mode: 0o700 });
        if (!lstatSync(marker).isDirectory()) {
            throw new Error(
                "Could not mark this session. Use manual recovery.",
            );
        }
        return;
    }
    if (lstatSync(marker, { throwIfNoEntry: false })?.isDirectory()) {
        rmdirSync(marker);
    }
}

function indexNote() {
    try {
        let index = lstatSync(INDEX, { throwIfNoEntry: false });
        if (!index?.isFile() || index.size === 0) {
            return "The queue index is missing or unusable. Follow the guide's recovery steps before acting.";
        }
        if (index.size > INDEX_LIMIT) {
            return "The queue index exceeds 8 KiB. Read it in sections and repair it before acting on unclear entries.";
        }
        return "";
    } catch {
        return "The queue index is unavailable. Follow the guide's recovery steps before acting.";
    }
}

async function handleHook() {
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (let chunk of process.stdin) {
        input += chunk;
        if (input.length > INPUT_LIMIT) {
            return;
        }
    }

    let event = JSON.parse(input);
    if (
        !event ||
        typeof event !== "object" ||
        Object.hasOwn(event, "agent_id")
    ) {
        return;
    }
    let pre_compact =
        event.hook_event_name === "PreCompact" &&
        ["auto", "manual"].includes(event.trigger);
    let recovery =
        event.hook_event_name === "SessionStart" &&
        ["compact", "resume"].includes(event.source);
    let marker = sessionMarker(event.session_id);
    if (
        (!pre_compact && !recovery) ||
        !marker ||
        !lstatSync(marker, { throwIfNoEntry: false })?.isDirectory()
    ) {
        return;
    }

    let handoff = [RECOVERY, indexNote()].filter(Boolean).join("\n");
    if (pre_compact) {
        console.log(`${SUMMARY}\n\n${handoff}`);
        return;
    }
    console.log(
        JSON.stringify({
            hookSpecificOutput: {
                hookEventName: "SessionStart",
                additionalContext: handoff,
            },
        }),
    );
}

let command = process.argv[2];
if (command === undefined) {
    await handleHook().catch(() => {});
} else if (command === "enable" || command === "disable") {
    try {
        setSession(command);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
} else {
    console.error("Expected enable, disable or hook input on stdin.");
    process.exitCode = 1;
}
