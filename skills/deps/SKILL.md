---
description: Analyze dependencies for a file or symbol
argument-hint: "<file-path> [--reverse]"
arguments: path flag
allowed-tools: mcp__plugin_constellation_constellation__code_intel
disable-model-invocation: true
disallowed-tools: Skill
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

**IMPORTANT: Do NOT invoke any skills or other commands. Directly call the MCP tool specified below.**

Analyze dependencies for the specified file.

**Arguments:**

- $path: File path (required)
- $flag: Optional "--reverse" or "-r" flag to show what depends ON this file

If no file path is provided, ask the user what file they want to analyze.

**For dependencies (default, when $flag is not "--reverse" or "-r"):**

Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
const filePath = "$path";
const [dependencies, circular] = await Promise.all([
  api.getDependencies({ filePath, depth: 2, includePackages: true, includeSymbols: true }),
  api.findCircularDependencies({ filePath, maxCycleLength: 6 }),
]);
let cycles = circular.cycles;
if (cycles.length === 0) {
  // The search may have stopped before it reached this file: a shorter one gets further
  const short = await api.findCircularDependencies({ filePath, maxCycleLength: 3 });
  cycles = short.cycles;
}
return { dependencies, cycles };
```

Present, starting with the brand line (values on one row joined with ` · `):

```
✦ >_CONSTELLATION://CODE_INTEL · deps
<file-path> · <n> internal · <m> external
Internal
  • <file> · <symbols imported from it>
External
  • <package>
Cycles       ✓ none found (up to 6 files)
```

1. **Summary**: count of internal vs external dependencies, on the line under the brand line. Both lists can name the same one several times, so count each file and package once
2. **Internal**: each entry in `dependencies.directDependencies` with a `filePath`, and its `importedSymbols`
3. **External**: the names in `dependencies.packages`, without the project's own code: see "What the lists cover"
4. **Cycles**: for each entry in `cycles` `✗ <severity> · a.ts ▸ b.ts ▸ a.ts` (the path in `files`). If the list is empty, `✓ none found (up to 6 files)`: don't say that there are no cycles. Otherwise say that there may be more, even with fewer than 50: in a project with many cycles, any list can be incomplete

Direct imports come in one response, while the indirect ones in `dependencies.transitiveDependencies` go two levels deep and stop at 500 files.

**What the lists cover.** Cycles, internal files and indirect files come only from imports that Constellation could match to a file in the project. An import it can't match counts as an external package, or is in neither list. So in any language, an empty list only means that none were found. Say so when you report one. `directDependents` also covers calls and references.

If a name under external packages starts with a dot, or matches a folder or module of the project, it is the project's own code. Report it that way, and say that cycles and indirect files through it are missing.

Imports are often not matched in these cases:

- **Go, Java, C# and Swift**: files often use each other without an import that leads to a file. In Go and Swift, an import of the project's own code leads to a folder, so it is in neither list.
- **Python**: absolute imports are matched only from the project root. In a `src/` layout, `from mypkg.b import X` therefore counts as external. `from package import module` leads to the package's `__init__.py`, not to the module.
- **TypeScript and JavaScript**: a path alias such as `src/*` is not matched when `tsconfig.json` has no `baseUrl`. Aliases that start with `@` or `~` don't need it. A `.js` file imported from a `.ts` file isn't matched either.

The search covers cycles of up to 6 files, because longer ones can take much longer to find in a large project. In a project with many cycles, a search can stop before it reaches this file, and the response doesn't say so. That is why the code searches again for cycles of up to 3 files when it finds none. A search can also stop after it has found only some of this file's cycles. So any list can be incomplete, not only an empty one or one with 50.

If the user asks specifically about circular dependencies, you may run the code once more with `maxCycleLength: 10` instead of 6. Then say "up to 10 files" instead of "up to 6 files". The longer search can stop even earlier, so if it finds none, still report the cycles you found before.

A search returns at most 50 cycles, the longest first, so with 50 the shorter ones may be missing.

**For dependents (when $flag is "--reverse" or "-r"):**

Call the `mcp__plugin_constellation_constellation__code_intel` tool with this code:

```javascript
const filePath = "$path";
return await api.getDependents({ filePath, depth: 2, includeSymbols: true, limit: 100 });
```

Present, starting with the brand line (values on one row joined with ` · `):

```
✦ >_CONSTELLATION://CODE_INTEL · deps
<file-path> · <n> dependent files
Dependents
  • <file> · <symbols it imports from this file>
ℹ Review these files before changing <file-path>.
```

1. **Summary**: how many files depend on this one, on the line under the brand line
2. **Dependents**: each entry in `directDependents`, with the `usedSymbols` it takes from this file
3. **Note**: suggest reviewing these files if planning changes

Dependents come up to 100 at a time: `pagination.total` is the full count, and when `pagination.hasMore` is true, call again with `offset: 100`, adding 100 for each further page, or say that the list is partial.

Highlight any circular dependencies as potential issues to address.

**If the call fails**, report it under the brand line as `✗ <error.code> · <headline> · <next step>`: the headline is `error.message` without its `[CODE]` prefix, the next step the first command in `error.guidance` (written with the CLI's `const` shorthand, as in `const auth`), with any other guidance indented below.

For these errors the guidance isn't enough, so report exactly this line instead, using the first one that fits:

- `AUTH_ERROR` with `Custom address` in `error.guidance[0]`: `✗ AUTH_ERROR · This project sends requests to <the address in that line> · only if you trust that address, set CONSTELLATION_ACCESS_KEY to a key from that server in one terminal, then reopen Claude Code from that same terminal`
- `AUTH_ERROR` with `[MISSING]` in `error.guidance[0]`: `✗ AUTH_ERROR · No usable access key was found · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- Any other `AUTH_ERROR`: `✗ AUTH_ERROR · Your access key wasn't accepted · const auth, then try again. If the error comes back, reopen Claude Code from a new terminal`
- `PROJECT_NOT_INDEXED`: `✗ PROJECT_NOT_INDEXED · Constellation doesn't know this project · check projectId in constellation.json and your organization access`
