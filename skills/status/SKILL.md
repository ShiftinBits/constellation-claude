---
description: Check Constellation API connectivity and authentication status
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Check the Constellation API connection status. Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
return await api.ping();
```

Start the reply with the line `✦ >_CONSTELLATION://CODE_INTEL · status`. Statuses are a glyph and a lowercase word (`✓ ok`, `⏱ <word>` in progress, `⚠ <word>` a warning, `✗ <word>`, `·` for not checked), and fields on one line are joined with ` · `.

**If successful** (`result.pong` is `true`), report:

```
✦ >_CONSTELLATION://CODE_INTEL · status
Connection   ✓ ok
Auth         ✓ ok
ℹ Run /constellation:diagnose to check the project's index.
```

**If the response has an error**, report it under the brand line, using the first row that fits:

| Error Code | Line |
|------------|------|
| `AUTH_ERROR` with `Custom address` in `error.guidance[0]` | `✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal` |
| `AUTH_ERROR` with `[MISSING]` in `error.guidance[0]` | `✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal` |
| Any other `AUTH_ERROR` | `✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal` |
| `AUTHZ_ERROR` | `✗ AUTHZ_ERROR · Your access key can't be used for this project · check the project and the key at app.constellationdev.io` |
| `PROJECT_NOT_INDEXED` | `✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access` |
| `API_UNREACHABLE` | `✗ API_UNREACHABLE · Constellation's API can't be reached · check your network and the apiUrl in constellation.json` |
| Other codes | `✗ <error.code> · <error.message without its [CODE] prefix> · <next step>`, where the next step is the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`), with any other guidance indented below |
| Missing error object | `✗ INVALID_RESPONSE · Unexpected response structure · run /constellation:diagnose`, then the raw result |

**If the tool call fails entirely**, report:

```
✦ >_CONSTELLATION://CODE_INTEL · status
✗ MCP_UNAVAILABLE · The Constellation MCP server isn't connected · restart Claude Code or run /constellation:diagnose
```

Keep the response brief and actionable.
