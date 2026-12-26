---
description: Quick health check for Constellation connectivity and authentication
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Run a quick Constellation health check. Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
await api.ping(); // fails with a clear error code if access is the problem
return await api.getCapabilities();
```

**Interpret the response and report.** Start with the line `✦ >_CONSTELLATION://CODE_INTEL · diagnose`, then one row per field. Statuses are a glyph and a lowercase word (`✓ ok`, `⏱ <word>` in progress, `⚠ <word>` a warning, `✗ <word>`, `· not checked`); values on one row are joined with ` · `. An error is one line, `✗ CODE · headline · next step`, under the rows.

### If the tool call FAILS ENTIRELY (timeout, connection error, MCP not found):

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✗ unreachable
API          · not checked
Auth         · not checked
Index        · not checked

✗ MCP_UNAVAILABLE · The Constellation MCP server isn't connected · restart Claude Code
  Check that npm can run the server version set in the plugin's .mcp.json (the one place the version is set)
```

### If `result.isIndexed` is true:

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✓ ok
Index        ✓ ok · <fileCount> files · <symbolCount> symbols · <supportedLanguages>
```

If `result.partialIndex` is present, show the index as `⚠ partial` instead of `✓ ok` and add the last line of `result.limitations`.

### If `result.isIndexed` is false and `result.limitations` contains "Project not indexed":

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✓ ok
Index        ⚠ not indexed

⚠ This branch hasn't been indexed yet · const index
```

### If `result.isIndexed` is false for any other reason:

The check itself failed, so don't suggest indexing.

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✓ ok
Index        · not checked

⚠ The index couldn't be checked · <the text in result.limitations> · try again later
```

### If the response has an error, check `error.code` and use the first one that fits:

**`AUTH_ERROR` with `Custom address` in `error.guidance[0]`:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          · not checked
Auth         ⚠ custom address
Index        · not checked

✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal
```

**`AUTH_ERROR` with `[MISSING]` in `error.guidance[0]`:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          · not checked
Auth         ✗ missing
Index        · not checked

✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal
```

**Any other `AUTH_ERROR`:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✗ error
Index        · not checked

✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal
```

**AUTHZ_ERROR:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✗ denied
Index        · not checked

✗ AUTHZ_ERROR · Your access key can't be used for this project · check the project and the key at app.constellationdev.io
```

**PROJECT_NOT_INDEXED:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✓ ok
Auth         ✓ ok
Index        ⚠ unknown project

✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access
```

**API_UNREACHABLE:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          ✗ unreachable
Auth         · not checked
Index        · not checked

✗ API_UNREACHABLE · Constellation's API can't be reached · check your network and the apiUrl in constellation.json
  Self-hosted: make sure the API is running at the configured URL
```

**Other errors:**

```
✦ >_CONSTELLATION://CODE_INTEL · diagnose
MCP server   ✓ ok
API          · not checked
Auth         · not checked
Index        · not checked

✗ <error.code> · <error.message without its [CODE] prefix> · <next step>
  <any other error.guidance lines, one per line>
```

The next step is the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`).

Keep the response brief and actionable.
