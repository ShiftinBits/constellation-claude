---
description: Analyze the impact of changing a symbol or file
argument-hint: "<symbol-name> [file-path]"
arguments: symbol path
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Analyze the impact of changing the specified symbol.

**Arguments:**

- $symbol: Symbol name (required)
- $path: File path (optional, helps disambiguate)

If no symbol name is provided, ask the user what symbol they want to analyze.

Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
const symbolName = "$symbol";
const filePath = "$path";

let target = { symbolName, filePath };
if (!filePath) {
  // A name alone is not enough: find the one symbol it refers to
  const { symbols } = await api.searchSymbols({ query: symbolName });
  const exact = symbols.filter((s) => s.name === symbolName);
  if (exact.length !== 1) {
    const candidates = exact.length ? exact : symbols;
    return { candidates: candidates.map(({ id, name, kind, filePath, line }) => ({ id, name, kind, filePath, line })) };
  }
  target = { symbolId: exact[0].id };
}
return await api.impactAnalysis({ ...target, depth: 3, excludeTests: false, excludeGenerated: false });
```

If it returns `candidates`, there was no single exact match. Pick the right one, or ask the user, then run the analysis with that candidate's `id`:

```javascript
return await api.impactAnalysis({ symbolId: "candidate-id", depth: 3, excludeTests: false, excludeGenerated: false });
```

An empty list means nothing in the index matches.

Keep `excludeTests: false` and `excludeGenerated: false`. Test files and generated files are left out by default, which makes the test counts read 0 and hides generated code that uses the symbol.

**If successful**, report in this layout, starting with the brand line. Values on one row are joined with ` · `:

```
✦ >_CONSTELLATION://CODE_INTEL · impact
<name> · <kind> · <filePath>:<line>
Risk         <risk> · <one-line rationale>
Scope        <impactedFileCount> files · <directDependentCount> direct dependents · <exported | not exported>
Tests        <testFileCount> test files · <productionFileCount> production files
Dependents
  • <name> · <kind> · <filePath>:<line>   (top 10 from directDependents)
Recommendations
  • <each of breakingChangeRisk.recommendations>
```

- **Symbol**: name, kind and location from `symbol`
- **Risk**: `breakingChangeRisk.riskLevel` as a glyph and an uppercase word: `✓ LOW`, `⚠ MEDIUM`, `✗ HIGH`, `✗ CRITICAL`, with the rationale from `breakingChangeRisk.factors`. `breakingChangeRisk` is missing when the symbol isn't exported. Then count the `directDependents` whose `relationshipType` isn't `IMPORTS`, take the level from that number (fewer than 5 is low, 5 to 15 medium, more than 15 high) and give it as the rationale. A public method of an exported class is usually marked as not exported too: say that code outside the project may still use it
- **Scope**: `summary.impactedFileCount`, `summary.directDependentCount` and `symbol.isExported`. When the symbol isn't exported, say that the scope and test counts include files that only import the symbol's file
- **Tests**: `summary.testFileCount` and `summary.productionFileCount`
- **Dependents**: one entry per file. For a widely used symbol the list can be incomplete, so say that. When the symbol isn't exported, leave out the `IMPORTS` entries, which only show that a file imports the symbol's file
- **Recommendations**: leave the heading out when there are none

**If high or critical risk**, emphasize caution and suggest reviewing dependents before making changes.

**If the call fails**, report it under the brand line as `✗ <error.code> · <headline> · <next step>`: the headline is `error.message` without its `[CODE]` prefix, the next step the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`), with any other guidance indented below.

For these errors the guidance isn't enough, so report exactly this line instead, using the first one that fits:

- `AUTH_ERROR` with `Custom address` in `error.guidance[0]`: `✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal`
- `AUTH_ERROR` with `[MISSING]` in `error.guidance[0]`: `✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- Any other `AUTH_ERROR`: `✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- `PROJECT_NOT_INDEXED`: `✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access`
