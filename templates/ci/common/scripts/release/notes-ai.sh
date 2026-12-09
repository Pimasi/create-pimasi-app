#!/bin/sh
set -eu
. "$(dirname -- "$0")/lib.sh"

initialise_output
umask 077
notesDir=$(mktemp -d "$out/notes-ai.XXXXXX")
trap 'rm -rf "$notesDir"' 0
trap 'exit 130' INT
trap 'exit 143' TERM
sh "$here/notes.sh" "${1:-}" "${2:-}" >"$notesDir/plain.md"
cp "$notesDir/plain.md" "$out/notes-plain.md"

fallback() {
    say "warning: model notes skipped: $1"
    cat "$notesDir/plain.md"
    exit 0
}

if [ -z "${OPENAI_API_KEY:-}" ]; then
    legacyWarning='ANTHROPIC_API_KEY is no longer read'
    if jq -en --arg key "${legacyWarning%% *}" '
        (env[$key] // "") != "" or
        ((try (env.RELEASE_DEPLOY_SECRETS_JSON // "{}" | fromjson | .[$key]) // "") != "")
    ' >/dev/null 2>&1; then
        fallback "OPENAI_API_KEY is not set ($legacyWarning)"
    fi
    fallback "OPENAI_API_KEY is not set"
fi

jq -n --arg model "${RELEASE_NOTES_MODEL:-gpt-6-luna}" \
    --rawfile instructions "$here/notes-style.md" --rawfile input "$notesDir/plain.md" \
    '{model: $model, instructions: $instructions, input: $input, max_output_tokens: 16000, store: false}' \
    >"$notesDir/request.json" 2>/dev/null || fallback "the request could not be prepared"
printf 'Authorization: Bearer %s\n' "$OPENAI_API_KEY" >"$notesDir/headers" || fallback "the request could not be prepared"
printf '%s/responses' "${OPENAI_BASE_URL:-https://api.openai.com/v1}" |
    jq -Rs '"url = " + tojson' -r >"$notesDir/curl.conf" 2>/dev/null || fallback "the request could not be prepared"
status=$(curl -q -s --globoff --proto =http,https --connect-timeout 10 --max-time 180 \
    -H "@$notesDir/headers" -H "Content-Type: application/json" \
    --data-binary "@$notesDir/request.json" \
    --output "$notesDir/response.json" --write-out "%{http_code}" \
    --config "$notesDir/curl.conf") || fallback "the request failed"
[ "$status" = 200 ] || fallback "the API returned HTTP $status"
jq -er 'select(.status == "completed") | [.output[] | select(.type == "message") | .content[] | select(.type == "output_text") | .text] | join("") | select(test("\\S"))' \
    "$notesDir/response.json" >"$notesDir/reply.md" 2>/dev/null || fallback "the reply was incomplete or empty"
jq -e -n --rawfile plain "$notesDir/plain.md" --rawfile reply "$notesDir/reply.md" \
    '[$plain | scan("\\b[0-9a-f]{7,40}\\b")] | all(.[]; . as $hash | $reply | contains($hash))' \
    >/dev/null || fallback "the reply dropped a commit hash"
cat "$notesDir/reply.md"
