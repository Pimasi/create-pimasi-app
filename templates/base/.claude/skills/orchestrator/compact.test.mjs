import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const SETTINGS = JSON.parse(
    readFileSync(new URL("../../settings.json", import.meta.url), "utf8"),
);
const SCRIPT = new URL("compact.mjs", import.meta.url);
const CLAUDE_ID = "claude-root";
const CODEX_ID = "codex-thread";
const PRE_COMPACT = {
    session_id: CLAUDE_ID,
    hook_event_name: "PreCompact",
    trigger: "auto",
};
const RESUME = {
    session_id: CLAUDE_ID,
    hook_event_name: "SessionStart",
    source: "resume",
};

function fakeRepo(t) {
    let root = mkdtempSync(join(tmpdir(), "orchestrator test "));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    let queue = join(root, ".tmp", "orchestrator");
    let script = join(root, ".claude", "skills", "orchestrator", "compact.mjs");
    let cwd = join(root, "nested");
    mkdirSync(dirname(script), { recursive: true });
    mkdirSync(queue, { recursive: true });
    mkdirSync(cwd);
    copyFileSync(SCRIPT, script);

    function run(command, args, input, session_env = {}) {
        let env = {
            PATH: process.env.PATH,
            CLAUDE_PROJECT_DIR: root,
            ...session_env,
        };
        let result = spawnSync(command, args, {
            cwd,
            env,
            input,
            encoding: "utf8",
        });
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stderr, "");
        return result.stdout;
    }

    return {
        queue,
        session(command, session_env = { CLAUDE_CODE_SESSION_ID: CLAUDE_ID }) {
            return run(process.execPath, [script, command], "", session_env);
        },
        hook(event) {
            let input =
                typeof event === "string" ? event : JSON.stringify(event);
            return run(process.execPath, [script], input);
        },
        registeredHook(event) {
            let handler = SETTINGS.hooks[event.hook_event_name][0].hooks[0];
            return run("sh", ["-c", handler.command], JSON.stringify(event));
        },
    };
}

function sessionContext(stdout) {
    let { hookSpecificOutput } = JSON.parse(stdout);
    assert.equal(hookSpecificOutput.hookEventName, "SessionStart");
    return hookSpecificOutput.additionalContext;
}

test("Claude registers both compaction triggers and both recovery sources", (t) => {
    let repo = fakeRepo(t);
    repo.session("enable");
    let pre_compact = SETTINGS.hooks.PreCompact[0];
    let session_start = SETTINGS.hooks.SessionStart[0];
    assert.equal(pre_compact.hooks[0].type, "command");
    assert.equal(session_start.hooks[0].type, "command");
    let trigger = new RegExp(pre_compact.matcher);
    let source = new RegExp(session_start.matcher);
    for (let value of ["auto", "manual"]) {
        assert.ok(trigger.test(value));
        let stdout = repo.registeredHook({ ...PRE_COMPACT, trigger: value });
        assert.match(stdout, /verbatim/);
        assert.match(stdout, /\.claude\/skills\/orchestrator\/compaction\.md/);
        assert.ok(stdout.length < 10_000);
    }
    for (let value of ["compact", "resume"]) {
        assert.ok(source.test(value));
        let stdout = repo.registeredHook({ ...RESUME, source: value });
        let context = sessionContext(stdout);
        assert.match(context, /\.claude\/skills\/orchestrator\/SKILL\.md/);
        assert.match(context, /\.claude\/skills\/orchestrator\/compaction\.md/);
        assert.match(context, /\.tmp\/orchestrator\/index\.md/);
    }
    for (let value of ["startup", "fork", "clear"]) {
        assert.equal(source.test(value), false);
    }
});

test("enable and disable are explicit and scoped to the current session and repository", (t) => {
    let repo = fakeRepo(t);
    let other_repo = fakeRepo(t);
    writeFileSync(
        join(repo.queue, "index.md"),
        "A queue left by a previous run\n",
    );
    assert.equal(repo.hook(PRE_COMPACT), "");
    assert.equal(repo.hook(RESUME), "");

    repo.session("enable");
    repo.session("enable");
    assert.notEqual(repo.hook(RESUME), "");
    assert.equal(other_repo.hook(RESUME), "");
    assert.equal(repo.hook({ ...RESUME, session_id: "other-root" }), "");

    repo.session("disable", { CLAUDE_CODE_SESSION_ID: "other-root" });
    assert.notEqual(repo.hook(RESUME), "");
    repo.session("disable");
    repo.session("disable");
    assert.equal(repo.hook(RESUME), "");
    assert.equal(
        readFileSync(join(repo.queue, "index.md"), "utf8"),
        "A queue left by a previous run\n",
    );
});

test("subagent, fork and malformed payloads on an enabled queue stay silent", (t) => {
    let repo = fakeRepo(t);
    repo.session("enable");
    for (let event of [
        { ...PRE_COMPACT, agent_id: "builder" },
        { ...RESUME, agent_id: "builder" },
        { ...RESUME, source: "fork" },
        { ...RESUME, source: "startup" },
        { ...RESUME, source: null },
        { ...PRE_COMPACT, trigger: "other" },
        { ...RESUME, hook_event_name: "Stop" },
        { ...RESUME, session_id: [CLAUDE_ID] },
        { ...RESUME, session_id: `../sessions/${CLAUDE_ID}` },
        { hook_event_name: "SessionStart", source: "resume" },
        "null",
        "{",
        "",
    ]) {
        assert.equal(repo.hook(event), "", JSON.stringify(event));
    }
});

test("Codex can opt in by thread ID and gets the SessionStart context shape", (t) => {
    let repo = fakeRepo(t);
    let codex = { CODEX_THREAD_ID: CODEX_ID };
    let event = { ...RESUME, session_id: CODEX_ID };
    repo.session("enable", { CLAUDE_CODE_SESSION_ID: CLAUDE_ID, ...codex });
    assert.equal(repo.hook(event), "");
    repo.session("enable", codex);
    for (let source of ["compact", "resume"]) {
        assert.match(
            sessionContext(repo.hook({ ...event, source })),
            /exact working briefs/,
        );
    }
    repo.session("disable", codex);
    assert.equal(repo.hook(event), "");
    assert.notEqual(repo.hook(RESUME), "");
});

test("missing and oversized index files produce bounded recovery directions", (t) => {
    let repo = fakeRepo(t);
    repo.session("enable");
    assert.match(
        sessionContext(repo.hook(RESUME)),
        /index is missing or unusable/,
    );
    let index = "private index data\n".repeat(700);
    writeFileSync(join(repo.queue, "index.md"), index);
    let stdout = repo.hook(PRE_COMPACT);
    assert.match(stdout, /exceeds 8 KiB/);
    assert.doesNotMatch(stdout, /private index data/);
    assert.ok(stdout.length < 10_000);
    assert.equal(readFileSync(join(repo.queue, "index.md"), "utf8"), index);
});

test("the handoff leads to the exact open brief without replaying it or archived work", (t) => {
    let repo = fakeRepo(t);
    repo.session("enable");
    mkdirSync(join(repo.queue, "work"));
    mkdirSync(join(repo.queue, "log"));
    let exact =
        'Keep  two spaces.\n\nCriterion: "résumé".\nCorrection: "Keep the first line."\nQuestion: "Which date?"\n';
    let index =
        "- Active [working brief](work/open.md)\n- Parked [working brief](work/parked.md)\n";
    writeFileSync(join(repo.queue, "index.md"), index);
    writeFileSync(join(repo.queue, "work/open.md"), exact);
    writeFileSync(join(repo.queue, "work/parked.md"), "Parked text\n");
    writeFileSync(join(repo.queue, "done.md"), "Closed text\n");
    writeFileSync(join(repo.queue, "log/closed.md"), "Archived chatter\n");

    for (let handoff of [
        repo.hook(PRE_COMPACT),
        sessionContext(repo.hook(RESUME)),
    ]) {
        assert.match(handoff, /\.tmp\/orchestrator\/index\.md/);
        assert.match(handoff, /exact working briefs for continuing items/);
        assert.match(handoff, /Open parked briefs only when needed/);
        assert.doesNotMatch(
            handoff,
            /Keep  two spaces|Parked text|Closed text|Archived chatter/,
        );
    }
    let active_path = readFileSync(join(repo.queue, "index.md"), "utf8").match(
        /^- Active \[.*?\]\((.*?)\)/mu,
    )[1];
    assert.equal(readFileSync(join(repo.queue, active_path), "utf8"), exact);
    assert.equal(readFileSync(join(repo.queue, "index.md"), "utf8"), index);
    assert.deepEqual(readdirSync(repo.queue).sort(), [
        "done.md",
        "index.md",
        "log",
        "sessions",
        "work",
    ]);
});
