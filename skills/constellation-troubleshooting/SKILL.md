---
name: constellation-troubleshooting
description: Diagnose and fix Constellation plugin problems such as API connection failures, authentication errors, indexing problems and MCP server startup issues.
when_to_use: Trigger when the user asks about "Constellation errors", "fix Constellation", "debug Constellation", "Constellation not working", "API connection issues", "indexing problems", "MCP server", "Failed to reconnect", mentions any Constellation error codes (AUTH_ERROR, PROJECT_NOT_INDEXED, etc.), or when Constellation commands fail.
allowed-tools: mcp__plugin_constellation_constellation__code_intel
---

<!-- Generated from the skills in constellation-mcp by scripts/export-skills.mjs. Do not edit. -->

# Constellation Troubleshooting

Find the cause, fix it, then check again. While Constellation is unavailable, carry on with text search and say that results may be incomplete.

## Find the cause

If the `mcp__plugin_constellation_constellation__code_intel` tool can't be called at all, go to "The MCP server won't start". Otherwise read `error.code` in its response:

| Code                                     | Go to                       |
| ---------------------------------------- | --------------------------- |
| `AUTH_ERROR`, `AUTHZ_ERROR`              | Access key and permissions  |
| `NOT_CONFIGURED`, `CWD_NOT_INDEXED`      | Project configuration       |
| `PROJECT_NOT_INDEXED`                    | Project and index           |
| `API_UNREACHABLE`, `SERVICE_UNAVAILABLE` | Connection                  |
| `SYMBOL_NOT_FOUND`, `FILE_NOT_FOUND`     | Nothing found               |
| Anything else                            | `references/error-codes.md` |

Some apps show only the structured part of a failed call. There, `error` is just the message, and the other fields are in `errorDetails`, such as `errorDetails.code`.

`error.guidance` lists the next steps for that error. If the cause still isn't clear, run the full check in `/constellation:diagnose`.

When you report an error to the user, start with `✦ >_CONSTELLATION://CODE_INTEL · <topic>` and put the error on one line as `✗ CODE · headline · next step`, for example `✗ API_UNREACHABLE · Constellation's API can't be reached · check your network`. Write every CLI command with its `const` shorthand (`const auth`, `const index`), even where the error guidance spells out `constellation`.

## First-time setup

In the terminal and the desktop app, the Constellation onboarding band above the prompt offers **Sign in** and **Index this project** buttons (on Windows it names the command to run in a terminal instead). The manual steps below still apply, in this order. Skip any that are already done. Where a step says to ask, wait for the user's answer before you act.

**If `constellation.json` already exists, check its `apiUrl` first.** If that names a server other than `https://api.constellationdev.io`, the access key is sent there, including one that is already set. Before you do anything else, show the user the address and ask whether they trust it. Show only the scheme, host and port, because the rest can hold a password. You don't need to ask if `CONSTELLATION_API_URL` already names the same server in your own shell: the user chose it, so go on as if they trust it.

- **If they don't trust it**, stop the setup, and don't call the `mcp__plugin_constellation_constellation__code_intel` tool in this project again, not even for another task. Once the user has removed or corrected `apiUrl` in `constellation.json`, restart Claude Code before you call the tool. If `CONSTELLATION_ACCESS_KEY` is set, treat the key as already sent to that address, because a plugin can call the tool by itself: see "Access key and permissions" below.
- **If they trust it**, follow the steps with these changes:
  - Step 2: don't suggest `const auth` or the **Sign in** button. The key must come from that server, so one that was set without `CONSTELLATION_API_URL` may be the wrong one: see "Access key and permissions" below.
  - Step 3: skip it. `const init` writes the file again without `apiUrl`, which moves the project to the default service.
  - Step 4: before you call the tool, check in your own shell that `CONSTELLATION_API_URL` names that server and that `CONSTELLATION_ACCESS_KEY` is set, without printing the key. If either is missing, don't call the tool yet. Ask the user to set `CONSTELLATION_API_URL` to the value of `apiUrl` and `CONSTELLATION_ACCESS_KEY` to the key from that server, both in one terminal, and to start Claude Code from that same terminal. With only `CONSTELLATION_API_URL` set, the MCP server sends that address the key from `~/.constellation/credentials.json`, which is the one for the default service. They shouldn't set the variables in a shell profile, because they apply to all their projects. Call the tool only once both are set, and skip the rest of step 4 unless it reports `[MISSING]`. In that case, ask the user to reopen Claude Code from that same terminal.
  - Step 6: don't run the index yourself. Ask the user to run `const index --wait` in the project root, in a terminal where they have set both `CONSTELLATION_API_URL` and `CONSTELLATION_ACCESS_KEY` as in step 4. A new terminal needs both again. The CLI ignores `apiUrl` in the file and reads only `CONSTELLATION_API_URL`, and your own shell can load the key for the default service again, even if the user set another one. Also tell the user what step 6 says about `git pull` and the upload, and wait until they say that the index is done.

1. Ask before installing the CLI globally with `npm install -g @constellationdev/cli`.
2. Check in your own shell whether `CONSTELLATION_ACCESS_KEY` is set, without printing its value: `test -n "$CONSTELLATION_ACCESS_KEY" && echo set`, or `Test-Path Env:CONSTELLATION_ACCESS_KEY` in PowerShell. If it is set, the user has signed in before. Otherwise, ask the user to run `const auth` in their own terminal.
3. Ask the user to run `const init` in their own terminal, in the project root. Check that `constellation.json` exists before you go on. If it existed before and has changed, restart Claude Code, unless step 4 has the user reopen Claude Code.
4. Call the `mcp__plugin_constellation_constellation__code_intel` tool, with the absolute path of the project root as `cwd` if `constellation.json` is new. Skip the rest of this step only if the variable was already set in step 2 and the tool doesn't report `[MISSING]` in `error.guidance[0]`. Otherwise, ask the user to reopen Claude Code from a new terminal, or to fully quit and reopen the desktop app. After that, the user continues this conversation (in a terminal: `claude --continue` in the same folder), or starts a new one and asks for the setup again. If the variable wasn't set in step 2, do this even if the `mcp__plugin_constellation_constellation__code_intel` tool already works: you do the indexing in step 6 yourself, and the CLI reads the key only from the environment variable, which you can't see yet. See "Access key and permissions" below.
5. Ask before committing `constellation.json` and any other files `const init` created. Say which branch is checked out.
6. Ask before running `const index --wait`, every time. Say that it runs `git pull` on the current branch. For a first index, also say that it uploads the structure of the code, such as file paths, the names used in it, how they connect and type annotations as written, but not the source files themselves.

The MCP server finds a new `constellation.json` by itself, but if it was started before the file existed, every call needs the absolute path of the project root as `cwd`. "Project and index" below says what else to expect from `const index`.

## The MCP server won't start

**Symptom:** "Failed to reconnect to plugin:constellation:constellation" or tool calls fail entirely.

1. Restart Claude Code. MCP connections are made at startup.
2. Check the MCP configuration. The server is built into the Constellation plugin, and its plugin-level `.mcp.json` is the one place the `@constellationdev/mcp` version is set. The entry should look like this, with `<version>` standing for that pinned version:

   ```json
   {
     "mcpServers": {
       "constellation": {
         "type": "stdio",
         "command": "npx",
         "args": ["-y", "@constellationdev/mcp@<version>"],
         "env": {
           "CONSTELLATION_ACCESS_KEY": "${CONSTELLATION_ACCESS_KEY}"
         }
       }
     }
   }
   ```

3. Check that npm can run that version.

## Access key and permissions

**`AUTH_ERROR`:** there is no usable access key, or the key was rejected. `error.guidance[0]` says which:

- `[MISSING]`: the MCP server found no usable key. If it refused the file `~/.constellation/credentials.json`, the line says why.
- `[INVALID]`: the `CONSTELLATION_ACCESS_KEY` environment variable is set, but its value doesn't have the form of a key.
- `[OK]`: the key has the right form, but it was rejected. The line says whether it came from the variable or from the file, and shows the last four characters of that key: note them before you start.

If the line also says `Custom address`, `constellation.json` sends the requests, and the key with them, to a server other than the default Constellation API. Before anything else, show the user that address and ask whether they trust it.

**If they don't trust it**, stop there, don't suggest a key, and don't call the `mcp__plugin_constellation_constellation__code_intel` tool in this project again, not even for another task. Once the user has removed or corrected `apiUrl` in `constellation.json`, restart Claude Code before you call the tool. If the line says `[OK]` or `[INVALID]`, or if the setup steps sent you here and `CONSTELLATION_ACCESS_KEY` is set, also tell them:

- The value of `CONSTELLATION_ACCESS_KEY` has already been sent to that address. If you came from the setup steps, assume so, because a plugin can call the tool by itself. If it is a Constellation key, they should revoke it in the Constellation web app and create a new one.
- They shouldn't use Constellation in this project until `apiUrl` in `constellation.json` is removed or corrected: see "Project configuration". Otherwise, the new key goes there as well.

**If they trust it**, the advice below applies. It also applies if `CONSTELLATION_API_URL` is set to another server in your own shell. The line doesn't say `Custom address` then, and you don't need to ask, because the user chose that address.

- Don't suggest `const auth`: it signs in to the default Constellation service, and it replaces the key that the user's other projects need.
- The key must come from that server. Ask the user to set `CONSTELLATION_ACCESS_KEY` to it only in the terminal they start the assistant from for this project, then to reopen the assistant from that same terminal. They shouldn't set it in a shell profile: the variable applies to all their projects, so the key would also be sent to the default Constellation API, and fail there.
- Every time this project needs an index, also where another section tells you to run it, ask the user to run `const index --wait` in the project root, in a terminal where they have set both `CONSTELLATION_API_URL` to that server and `CONSTELLATION_ACCESS_KEY` to its key. Add `--full` if that section does. Don't run it yourself: the CLI ignores `apiUrl` in `constellation.json`, and your own shell can load the key for the default service again, even if the user set another one. Also tell the user what "Project and index" says about `git pull` and the upload.

For the default address:

1. Ask the user to run `const auth` in their own terminal. If the key was rejected, say that they have to choose to replace the existing key, because the default answer is No. Don't run it yourself: it asks before it replaces a stored key, so without a terminal it keeps the rejected key and still reports success.
2. Call the `mcp__plugin_constellation_constellation__code_intel` tool again. Newer CLI versions also save the key to `~/.constellation/credentials.json`, and the MCP server picks that up while it is running. If the error comes back, ask the user to reopen the assistant, as described below.
3. If the key has expired or been revoked, create a new one in the Constellation web app.

**When reopening is always needed.** In these cases, don't wait for the error to come back:

- `error.guidance[0]` contains `[INVALID]`, or `[OK]` with `CONSTELLATION_ACCESS_KEY`. The variable takes priority over the file, so the MCP server keeps using the old key.
- `constellation.json` sets a custom API address in `apiUrl`. The file isn't used there, only the variable.
- You are going to index the project, and `CONSTELLATION_ACCESS_KEY` isn't set in your own shell. The CLI reads the key only from the variable, even when the `mcp__plugin_constellation_constellation__code_intel` tool already works.

**How to reopen the assistant.** The MCP server gets its environment from the app that starts it, so starting only the server again passes on the old key. The user has to open a new terminal and start the assistant from there, or fully quit and reopen the desktop app. After that, the user continues this conversation (in a terminal: `claude --continue` in the same folder), or starts a new one and asks for the setup again. Skip the finished steps.

- On Linux, a new terminal that isn't a login shell doesn't read `~/.profile`, where the key is stored. There, the user runs `source ~/.profile` first, or logs out and in again.

**If the error comes back after reopening**, read `error.guidance[0]` again:

- The old last four characters, or `[INVALID]`: the app may have been started from an old environment, so reopen it once more, as described above. If nothing changes, the key is set somewhere else. `const auth` only updates the variable in the user's own environment. It can't change a key in the server's `env` entry in the MCP configuration, in the app's settings or in another shell file, such as `~/.zshrc`. Ask the user to remove or update it there, then to reopen the assistant again.
- `[MISSING]`: the server's entry in the MCP configuration may not pass the variable on. See "The MCP server won't start".

**`AUTHZ_ERROR`:** the key is valid, but it can't be used for this project. In the Constellation web app, check that the project is active and that the key has access to it.

Never print the key or paste it into a chat, a file or a commit.

## Project configuration

The server reads `constellation.json` once. After any change to it, restart Claude Code.

**`CWD_NOT_INDEXED`:** `cwd` points to a repository without a `constellation.json`, often the root of a workspace that holds several projects. Call the `mcp__plugin_constellation_constellation__code_intel` tool again with `cwd` set to one of the folders in `error.context.candidates`. If there are none, ask the user to run `const init` in their own terminal, in the project root.

**`NOT_CONFIGURED`:** `cwd` doesn't exist, isn't in a git repository, or its `constellation.json` can't be read. `error.message` says which. Pass the absolute path of the project as `cwd`, or ask the user to run `const init` in their own terminal to recreate the file.

## Project and index

**Before you run `const index`:** ask the user every time, and wait for the answer. Say that it runs `git pull` on the current branch. For a first index, also say that it uploads the structure of the code, such as file paths, the names used in it, how they connect and type annotations as written, but not the source files themselves.

- If `apiUrl` in `constellation.json` or `CONSTELLATION_API_URL` names a server other than `https://api.constellationdev.io`, don't run the index yourself: see "Access key and permissions".
- It indexes committed code only. It stops if there are uncommitted changes, or if the current branch isn't the one named in `constellation.json`. It also stops if `git pull` fails, for example because the branch has no upstream. Ask the user before you push the branch or set an upstream.
- Always use `--wait`. Without it, the command can return while the server is still working.
- It can take several minutes, so run it in the background or with a long time limit. Stopping it cancels the index, even after the upload.
- If it says that this commit is already being indexed, or that the index is still processing, don't run it again: check later with `/constellation:diagnose`.
- After a repeat run, compare `asOfCommit` in the response of any query with the current commit to see whether the new index is there. The status check also passes with the old one. If the command says "No changes detected", the index is current, even when `asOfCommit` is older.
- If it stops at "Would you like to update now?", run it again.

**`PROJECT_NOT_INDEXED`:** Constellation has no such project for this key.

1. Check that `projectId` in `constellation.json` matches a project in the Constellation web app, in the organization that owns the key. If you change it, restart Claude Code: see "Project configuration".
2. If the project has never been indexed, ask the user, then run `const index --wait` in the project root. If it reports that the project isn't registered or is inactive, fix that in the web app first.

**Empty results without an error:** when `resultContext.reason` is `branch_not_indexed`, the branch in `constellation.json` has no index yet. Ask the user, then run `const index --wait` on that branch.

**Out-of-date results:** compare `asOfCommit` in the response with the current commit. If they differ, ask the user, then run `const index --wait`. If results still look wrong, ask again, then rebuild with `const index --full --wait`.

## Connection

1. Check the network connection, and any proxy or firewall.
2. Check the service status at https://status.constellationdev.io/.
3. If the project sets `apiUrl` in `constellation.json`, or `CONSTELLATION_API_URL` is set, check that the address is right. If you change it, restart Claude Code: see "Project configuration".

## Nothing found

`SYMBOL_NOT_FOUND` and `FILE_NOT_FOUND` usually mean the item isn't in the index, not that something is broken.

1. Search with a shorter or partial name.
2. Check the spelling, and use a path relative to the project root.
3. Check that the file's extension is listed under `languages` in `constellation.json`.
4. If the code is new, ask the user before you commit it and run `const index --wait`. Only committed code is indexed. See "Project and index".

## All error codes

See `references/error-codes.md`.
