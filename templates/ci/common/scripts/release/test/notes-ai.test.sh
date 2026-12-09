#!/bin/sh
. "$(dirname -- "$0")/harness.sh"
. "$(dirname -- "$0")/http-stub.sh"
sandbox
start_http_stub
REAL_CURL=$(command -v curl)
export REAL_CURL
cat >"$tmp/bin/curl" <<'CURL'
#!/bin/sh
printf '%s\n' "$@" >>"$STATE/curl-arguments"
for argument in "$@"; do
    case "$argument" in
        @*/headers)
            stat -c '%a' "${argument#@}" >"$STATE/header-mode"
            cat "${argument#@}" >"$STATE/model-headers"
            ;;
    esac
done
cat "$RELEASE_OUT/notes-plain.md" >"$STATE/plain-at-request"
if [ -f "$STATE/capture-url" ]; then
    exec "$REAL_CURL" "$@" --proxy http://127.0.0.1:1 --noproxy '' \
        --write-out '%{url_effective}' >"$STATE/curl-url" 2>/dev/null
fi
exec "$REAL_CURL" "$@"
CURL
chmod +x "$tmp/bin/curl"

base=$(commit "chore: scaffold")
commit "fix(api): retain the original payload" >/dev/null
head=$(commit "feat(web): add export")
sh "$release/notes.sh" "$base" "$head" >"$tmp/plain.md"
plain=$(cat "$tmp/plain.md")
rewritten=$(printf '%s\n' "$plain" | sed 's/add export/Export data/')
unset OPENAI_API_KEY OPENAI_BASE_URL RELEASE_NOTES_MODEL RELEASE_DEPLOY_SECRETS_JSON
legacy_warning='OPENAI_API_KEY is not set (ANTHROPIC_API_KEY is no longer read)'
legacy_key=${legacy_warning#*\(}
legacy_key=${legacy_key%% *}
unset "$legacy_key"
: >"$STATE/curl-arguments"
: >"$STATE/curl-url"
: >"$STATE/capture-url"

ai_notes() {
    sh "$release/notes-ai.sh" "$base" "$head" 2>"$tmp/ai.log"
}

check_fallback() {
    status=0
    comparison=0
    request=
    request_log=
    case "${3:-}" in
        no-request) request_log=$STATE/curl-arguments ;;
        no-http-request) request_log=$STATE/http-requests ;;
    esac
    if [ -n "$request_log" ]; then
        before=$(cat "$request_log")
    fi
    ai_notes >"$tmp/fallback.md" || status=$?
    cmp -s "$tmp/plain.md" "$tmp/fallback.md" || comparison=$?
    if [ -n "$request_log" ] && [ "$before" != "$(cat "$request_log")" ]; then
        request=$(printf '\nUnexpected request\n%s' "$(cat "$request_log")")
    fi
    check "$1" "$(printf 'Exit 0, plain notes comparison 0\n==> warning: model notes skipped: %s' "$2")" \
        "$(printf 'Exit %s, plain notes comparison %s\n%s%s' "$status" "$comparison" "$(cat "$tmp/ai.log")" "$request")"
}

model_reply() {
    jq -n --arg status "$1" --arg reply "$2" \
        '{status: $status, output: [{type: "message", content: [{type: "output_text", text: $reply}]}]}' >"$STATE/http-reply"
}

check_fallback "no key warns without a model request" "OPENAI_API_KEY is not set" no-request
export "$legacy_key=legacy-test-key"
check_fallback "the old key alone warns without a model request" "$legacy_warning" no-request
unset "$legacy_key"
RELEASE_DEPLOY_SECRETS_JSON=$(jq -cn --arg key "$legacy_key" '{($key): "legacy-test-key"}')
export RELEASE_DEPLOY_SECRETS_JSON
check_fallback "the old key in GitHub secrets warns without a model request" "$legacy_warning" no-request

OPENAI_API_KEY=local-test-key
export OPENAI_API_KEY
: >"$STATE/curl-url"
check_fallback "a blocked default request falls back" "the request failed"
check "the default Responses API URL is used" "https://api.openai.com/v1/responses" "$(cat "$STATE/curl-url")"
rm "$STATE/capture-url"
: >"$STATE/curl-arguments"
: >"$STATE/header-mode"
: >"$STATE/model-headers"
: >"$STATE/plain-at-request"

OPENAI_BASE_URL="$HTTP_STUB_URL/proxy/{first,second}/v1"
export OPENAI_BASE_URL
model_reply completed "$rewritten"
rm -f "$RELEASE_OUT/notes-plain.md"
check "the new key can use a completed reply with the old key in GitHub secrets" "$rewritten" "$(ai_notes)"
unset RELEASE_DEPLOY_SECRETS_JSON
check "a model reply never replaces the stored plain notes" "$plain" "$(cat "$RELEASE_OUT/notes-plain.md")"
headers=$(cat "$STATE/http-headers")
contains "the Responses endpoint takes the base URL literally" "POST /proxy/{first,second}/v1/responses " "$headers"
contains "Bearer authorisation is sent" "Authorization: Bearer local-test-key" "$headers"
contains "JSON content type is sent" "Content-Type: application/json" "$headers"
check "authorisation comes from the header file" "Authorization: Bearer local-test-key" "$(cat "$STATE/model-headers")"
check "the header file permissions are private" "600" "$(cat "$STATE/header-mode")"
comparison=0
cmp -s "$tmp/plain.md" "$STATE/plain-at-request" || comparison=$?
check "the plain notes are written before the model request" "0" "$comparison"
arguments=$(cat "$STATE/curl-arguments")
contains "the connect timeout is passed" "$(printf '%s\n' --connect-timeout 10)" "$arguments"
contains "the total timeout is passed" "$(printf '%s\n' --max-time 180)" "$arguments"
check "the default model is sent" "gpt-6-luna" "$(jq -r .model "$STATE/http-body")"
check "the output token limit is sent as a number" "number 16000" "$(jq -r '.max_output_tokens | "\(type) \(.)"' "$STATE/http-body")"
check "response storage is disabled" "boolean false" "$(jq -r '.store | "\(type) \(.)"' "$STATE/http-body")"
check "the style guide is sent exactly" "true" \
    "$(jq -r --rawfile expected "$release/notes-style.md" '.instructions == $expected' "$STATE/http-body")"
check "the deterministic notes are sent exactly" "true" \
    "$(jq -r --rawfile expected "$tmp/plain.md" '.input == $expected' "$STATE/http-body")"
check "only the supported body keys are sent" "input,instructions,max_output_tokens,model,store" "$(jq -r 'keys | join(",")' "$STATE/http-body")"

OPENAI_BASE_URL=$HTTP_STUB_URL/v1
RELEASE_NOTES_MODEL=custom-model ai_notes >/dev/null
check "the configured model is sent" "custom-model" "$(jq -r .model "$STATE/http-body")"
jq -n --arg reply "$rewritten" '
    {status: "completed", output: [
        {type: "reasoning", content: [{type: "output_text", text: "ignored reasoning"}]},
        {type: "message", content: [
            {type: "output_text", text: "First "},
            {type: "refusal", refusal: "ignored refusal"},
            {type: "output_text", text: "block\n"}
        ]},
        {type: "message", content: [{type: "output_text", text: $reply}]}
    ]}' >"$STATE/http-reply"
check "every output text part is joined in order" "$(printf 'First block\n%s' "$rewritten")" "$(ai_notes)"

printf '500\n' >"$STATE/http-status"
check_fallback "HTTP 500 warns and falls back" "the API returned HTTP 500"
printf '201\n' >"$STATE/http-status"
check_fallback "even HTTP 201 warns and falls back" "the API returned HTTP 201"
printf '200\n' >"$STATE/http-status"

model_reply incomplete "$rewritten"
check_fallback "an incomplete status warns and falls back" "the reply was incomplete or empty"
for reply in "" "   "; do
    model_reply completed "$reply"
    check_fallback "empty or blank text warns and falls back" "the reply was incomplete or empty"
done
jq -n '{status: "completed", output: [{type: "message", content: [{type: "refusal", refusal: "No text"}]}]}' >"$STATE/http-reply"
check_fallback "a response with no output text warns and falls back" "the reply was incomplete or empty"
model_reply completed "No commit hashes remain"
check_fallback "dropping all hashes warns and falls back" "the reply dropped a commit hash"
model_reply completed "$(printf '%s\n' "$rewritten" | sed '/retain the original payload/d')"
check_fallback "dropping just one hash warns and falls back" "the reply dropped a commit hash"
printf 'invalid JSON\n' >"$STATE/http-reply"
check_fallback "malformed JSON warns and falls back" "the reply was incomplete or empty"
OPENAI_BASE_URL=http://127.0.0.1:1
check_fallback "a network failure warns and falls back" "the request failed"
model_reply completed "$rewritten"
OPENAI_BASE_URL=$(printf '%s/v1"\nurl = "%s/injected' "$HTTP_STUB_URL" "$HTTP_STUB_URL")
check_fallback "a malformed base URL falls back without injecting a request" "the request failed" no-http-request
OPENAI_BASE_URL=$HTTP_STUB_URL/v1

inert=$(printf '%s\n$(touch %s/model-owned)\n' "$rewritten" "$tmp")
model_reply completed "$inert"
check "model text remains data" "$inert" "$(ai_notes)"
check "model text cannot execute commands" "no" "$(if [ -e "$tmp/model-owned" ]; then printf yes; else printf no; fi)"
lacks "credentials never appear in curl arguments" "local-test-key" "$(cat "$STATE/curl-arguments")"
check "a successful response leaves the log empty" "" "$(cat "$tmp/ai.log")"
done_testing
