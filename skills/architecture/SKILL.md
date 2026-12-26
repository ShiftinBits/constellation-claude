---
description: Get a high-level overview of the codebase architecture
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Retrieve a high-level architectural overview of the codebase.

Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
return await api.getArchitectureOverview({});
```

If `metadata.totalFiles` is 0, the branch has not been indexed. Say so, and suggest running `const index`.

**Present the following**, starting with the brand line (values on one row joined with ` · `):

```
✦ >_CONSTELLATION://CODE_INTEL · architecture
<primaryLanguage> · <totalFiles> files · <symbols.total> symbols
Languages
  • <language> · <fileCount> files · <percentage>%
Symbols
  • <kind> · <count>
Hotspots
  • <path> · <incomingCount> in · <outgoingCount> out
Packages
  • <package>
```

The tool puts these fields under `result`:

1. **Project**: `metadata.primaryLanguage`, `metadata.totalFiles` and `structure.symbols.total`
2. **Languages**: `language`, `fileCount` and `percentage` for each entry in `metadata.languages`
3. **Symbols**: the ten most common kinds in `structure.symbols.byKind` with their counts, and `structure.symbols.exported`
4. **Hotspots**: `path`, `incomingCount` and `outgoingCount` for each of `dependencies.internal.mostConnectedFiles`. These are the hub files, and only the top five
5. **Packages**: `name` and `usageCount` for each of `dependencies.external.topPackages`, which holds only the ten most used
6. **Observations**, if useful: mostly functions or mostly classes, how the languages are split, or many connections through a few files

Keep it short and easy to scan.

**If the call fails**, report it under the brand line as `✗ <error.code> · <headline> · <next step>`: the headline is `error.message` without its `[CODE]` prefix, the next step the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`), with any other guidance indented below.

For these errors the guidance isn't enough, so report exactly this line instead, using the first one that fits:

- `AUTH_ERROR` with `Custom address` in `error.guidance[0]`: `✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal`
- `AUTH_ERROR` with `[MISSING]` in `error.guidance[0]`: `✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- Any other `AUTH_ERROR`: `✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- `PROJECT_NOT_INDEXED`: `✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access`
