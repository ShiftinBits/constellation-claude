---
description: Find orphaned/dead code that is exported but never imported
argument-hint: "[kind: function|class|type|interface|constant|variable]"
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Find exported code that is never imported or used anywhere in the codebase.

**Arguments:**

- $ARGUMENTS: Optional filter by symbol kind (function, class, type, interface, constant, variable), as "--kind function" or just "function". "variable" includes constants

Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
const kind = "$ARGUMENTS".trim().replace(/^(?:--kind|-k)\s+/, "");
const kinds = kind === "variable" ? ["variable", "constant"] : [kind];
return await api.findOrphanedCode({ ...(kind ? { filterByKind: kinds } : {}), limit: 100 });
```

**Files that are never checked.** An unused export in one of these files is not listed:

- Test files
- Entry points: `{index,main,server,cli,app,start}.{ts,js,mjs,cjs}` in any folder, and scripts in `bin/` folders
- Everything in folders that frameworks usually load by themselves, such as `tools/`, `plugins/`, `handlers/`, `commands/`, `middleware/`, `routes/`, `controllers/`, `processors/`, `workers/`, `guards/`, `interceptors/`, `pipes/` and `filters/`

The folder names count only inside another folder: `src/tools/` is skipped, but a `tools/` folder at the top of the project is checked.

**If orphaned code is found**, present, starting with the brand line (values on one row joined with ` · `):

```
✦ >_CONSTELLATION://CODE_INTEL · unused
<total> unused exports · <n> function · <n> class · ...   (kinds only for a complete list)
<file> · <count>
  • <name> · <kind> · line <lineEnd>
```

1. **Summary**: `summary.totalOrphanedSymbols`, broken down by kind (function, class, etc.). If `pagination.hasMore` is true, leave out the counts per kind and say that the list shows the first 100
2. **Files with Most Orphans**: group `orphanedSymbols` by file, sorted by count (show top 20)
3. **For Each File**: the symbol names and kinds. Results carry no start line; show `line <lineEnd>` only when `lineEnd` is present

**Recommendations to include:**

- Review each orphaned export to confirm it's truly unused
- Some may be entry points or dynamically imported
- Consider removing confirmed dead code to reduce maintenance burden
- Focus on files with multiple orphans first
- Some files are never checked, so the list may not be complete. Name the ones that matter in this project

**If no orphans are found**, check `resultContext.reason`. For `branch_not_indexed`, report `⚠ This branch hasn't been indexed yet · const index` under the brand line. Otherwise report `✓ No unused exports in the files that were checked`.

**If the call fails**, report it under the brand line as `✗ <error.code> · <headline> · <next step>`: the headline is `error.message` without its `[CODE]` prefix, the next step the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`), with any other guidance indented below.

For these errors the guidance isn't enough, so report exactly this line instead, using the first one that fits:

- `AUTH_ERROR` with `Custom address` in `error.guidance[0]`: `✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal`
- `AUTH_ERROR` with `[MISSING]` in `error.guidance[0]`: `✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- Any other `AUTH_ERROR`: `✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- `PROJECT_NOT_INDEXED`: `✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access`
