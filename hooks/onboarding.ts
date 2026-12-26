import { atom, read, update } from 'claude-code';
import type {
	ElementTable,
	EngineInterface,
	On,
	ProcessRunInit,
	ProcessRunResult,
	ProcessSpawnChunk,
	ProcessSpawnRequest,
	RenderElement,
} from 'claude-code';
import type { ConstellationBand, ConstellationOnboardingState, ConstellationTask } from '../types';
import { FRESHNESS_SHAPE, freshnessBand, showsFreshness } from './freshness';
import { hasKeyFile, KEY_PATTERN, keyFileRefusal } from './keyfile';
import { absolute, canDraw, codeIntel, gitRoot, isRecord, parseToolText, projectRoot, relativeTo } from './lib';
import type { CodeIntelEnvelope, McpPort } from './lib';
import { badge, brandMark, branded, buttonRow, forTheme, onboarding, scheme } from './theme';
import type { Scheme, Tone } from './theme';

/** What `constellation index` prints when the project ID is unknown to Constellation. */
export const NOT_REGISTERED_OUTPUT = /Project not registered|PROJECT_NOT_REGISTERED/;

/** How long a theme read serves draws: a running CLI draws the band again for each line it prints. */
const THEME_MS = 1000;

/** Where a project is created and its ID found. */
const WEB_APP = 'https://app.constellationdev.io';

/** How long the stored key read-back may take: a profile that prompts must not hold up the session. */
const READ_BACK_MS = 5000;

/** Where Windows keeps `reg`: by absolute path, so a `reg` in the working directory is never run. */
const REG = 'C:\\Windows\\System32\\reg.exe';

/** Prints the shell's PATH, then where the CLI is: the PATH line is marked, so it never reads as the CLI's path. */
export const CLI_LOOKUP = `printf 'PATH=%s\\n' "$PATH"; command -v constellation`;

/** How the CLI is installed, and where the docs say so. */
const INSTALL_COMMAND = 'npm i -g @constellationdev/cli';
const INSTALL_DOCS = 'https://docs.constellationdev.io/cli/#installation';

/** What a sign-in that stored a new key says, before the reload. */
const CONNECTED = 'Connected';
const CONNECTED_NO_PROJECT = 'Connected. Run const init in this repo to set it up';

/** A failed sign-in's line where the CLI said nothing, and the sign-in step where no `/bin/sh` runs (Windows). */
const AUTH_IN_TERMINAL = 'Run const auth in a terminal';

/** An index press where no `constellation.json` sits at or above the session's directory, and the index step where no `/bin/sh` runs. */
const INDEX_IN_PROJECT = 'Run const index in a terminal, in the project directory';

/** The band's states. The first that holds wins, in this order. */
export type OnboardingState = ConstellationOnboardingState;

/** The CLI run in progress. */
export type Task = ConstellationTask;

/** What the band draws, kept in `$.state` (the `band` key) so a reload keeps it. */
export type Band = ConstellationBand;

/** The shape tag of the `band` state key; each file that reads or writes it builds its atom with it. */
export const BAND_SHAPE = 'band-1';

/** The band that shows nothing. */
export const NO_BAND: Band = {};

const BAND = atom({ plugin: 'constellation', key: 'band' } as const, NO_BAND, { shape: BAND_SHAPE });
const FRESHNESS = atom({ plugin: 'constellation', key: 'freshness' } as const, null, { shape: FRESHNESS_SHAPE });

/** What the band's state is decided from. */
export type OnboardingFacts = {
	/** The session has an access key: `isConfigured`. */
	configured: boolean;
	/** A key the CLI stored was read back. */
	stored?: boolean;
	/** The error code of the latest code_intel answer. */
	code?: string;
	/** The project roots `CWD_NOT_INDEXED` found under the git root. */
	candidates?: readonly string[];
	/** The CLI's own output said the project is not registered. */
	notRegistered?: boolean;
	/** `constellation auth` or `constellation index` is running. */
	running?: boolean;
};

/** The band's state for `facts`: the first row that holds, else undefined (nothing to show). */
export function onboardingState(facts: OnboardingFacts): OnboardingState | undefined {
	if (!facts.configured && facts.stored !== true) return 'not-set-up';
	if (facts.code === 'AUTH_ERROR') return 'sign-in-again';
	if (facts.code === 'CWD_NOT_INDEXED' && (facts.candidates ?? []).length === 0) return 'no-project';
	if (facts.code === 'PROJECT_NOT_REGISTERED' || facts.notRegistered === true) return 'not-registered';
	if (facts.code === 'PROJECT_NOT_INDEXED') return 'not-indexed';
	if (facts.running === true) return 'working';
	return undefined;
}

/**
 * The last key in `output` that matches `KEY_PATTERN`, else undefined. Each
 * line's last word counts, which covers `printenv` (the value alone, between
 * whatever a profile prints) and `reg query`
 * (`CONSTELLATION_ACCESS_KEY    REG_SZ    ak:...`).
 */
export function parseStoredKey(output: string): string | undefined {
	let found: string | undefined;
	for (const line of output.split('\n')) {
		const token = line.trim().split(/\s+/).pop() ?? '';
		if (KEY_PATTERN.test(token)) found = token;
	}
	return found;
}

/** The last line of `output` that is an absolute POSIX path, else undefined. */
export function parseCliPath(output: string): string | undefined {
	let found: string | undefined;
	for (const raw of output.split('\n')) {
		const line = raw.trim();
		if (line.startsWith('/')) found = line;
	}
	return found;
}

/**
 * The last complete, non-empty line of `buffer`, else undefined. Text after
 * the last newline is still being written, so it waits. A carriage return
 * redraws a line in place, so what follows the last one in a line is kept.
 */
export function lastLine(buffer: string): string | undefined {
	const lines = buffer.split('\n').slice(0, -1);
	for (let i = lines.length - 1; i >= 0; i--) {
		const shown = (lines[i] ?? '')
			.split('\r')
			.map((part) => part.trim())
			.filter((part) => part !== '')
			.pop();
		if (shown !== undefined) return shown;
	}
	return undefined;
}

/** The http(s) URL on or after the line that says "open this URL manually", else undefined. */
export function manualUrl(buffer: string): string | undefined {
	const at = buffer.indexOf('open this URL manually');
	if (at < 0) return undefined;
	const from = buffer.lastIndexOf('\n', at) + 1;
	return /https?:\/\/[^\s'"<>]+/.exec(buffer.slice(from))?.[0];
}

/** Runs a command, as `$.process.run`. */
export type Run = (argv: readonly string[], init: ProcessRunInit) => Promise<Pick<ProcessRunResult, 'exitCode' | 'stdout'>>;

/**
 * What the onboarding calls. `claude plugin validate` follows `$` only into
 * functions of the same file, so a handler spells each call in a closure.
 */
export type OnboardingPorts = {
	run: Run;
	exists: (path: string) => Promise<boolean>;
	/** Reads a file's text, as `$.fs.read`. */
	read: (path: string) => Promise<string>;
	/** Sets `CONSTELLATION_ACCESS_KEY` for the session and what it starts. */
	envSet: (key: string) => Promise<unknown>;
	after: (ms: number, fn: () => void) => void;
	mcp: McpPort;
	/** Runs `/reload-plugins`, which restarts the MCP server with the session's environment. */
	reload: () => Promise<unknown>;
	toast: (text: string) => void;
	/** Reads the band from `$.state`: `() => read($, BAND)`. */
	band: () => Promise<Band>;
	/**
	 * Changes the band in `$.state`, which draws it again: `(change) => update($, BAND, change)`.
	 * `change` runs again when another write landed first, so it only computes.
	 */
	setBand: (change: (band: Band) => Band) => Promise<Band>;
	/** Writes `text` as a transcript line when no surface of the session draws the band. */
	log: (text: string) => Promise<void>;
};

/** How a state change is told: the band in `$.state`, and a line where nothing draws. */
type Notify = Pick<OnboardingPorts, 'band' | 'setBand'> & Partial<Pick<OnboardingPorts, 'log'>>;

/** The one line a session that cannot draw the band gets, with the command to run. */
const LOG_STEP: Readonly<Record<Exclude<OnboardingState, 'working'>, string>> = {
	'not-set-up': 'run const auth',
	'sign-in-again': 'run const auth',
	'no-project': 'run const init',
	'not-registered': 'check projectId in constellation.json',
	'not-indexed': 'run const index',
};

/** The states an error put up, which a later success takes down. */
const ERROR_STATES: ReadonlySet<OnboardingState> = new Set(['sign-in-again', 'not-indexed', 'not-registered', 'no-project']);

/**
 * Module state, cleared by `registerOnboarding` and `resetOnboarding`.
 * `generation` changes with each, so work started before a reset can tell.
 * What the band shows is not here but in `$.state` (`Band`).
 */
let generation = 0;
/** The CLI run in progress; it ends with its child, whatever resets meanwhile. */
let running: Task | undefined;
/** What the running or last CLI run printed. */
let buffer = '';
/** A session that cannot draw gets one line. */
let logged = false;
/** Whether a POSIX `/bin/sh` is present, once asked: Windows has none, and the band starts no CLI there. */
let shell: boolean | undefined;
/** The repository's stored dismissal, by its store key: only this plugin writes it, so one read serves every draw. */
let dismissal: { key: string; value: unknown } | undefined;
/** Claude Code's theme and when it was read: `/theme` raises no event, so a read older than THEME_MS is read again. */
let theme: { value: unknown; readAt: number } | undefined;
/** The git root (else the working directory) the session started in: dismissals are kept per repository. */
let repoRoot: string | undefined;

/** A band showing `state`, with `detail` under its headline, and the install hint when `cliMissing`. */
function bandOf(state: OnboardingState | undefined, detail?: string, cliMissing?: boolean): Band {
	return {
		...(state === undefined ? {} : { state }),
		...(detail === undefined ? {} : { detail }),
		...(cliMissing === true ? { cliMissing } : {}),
	};
}

/**
 * Puts up `next`, with `line` under its headline, unless a CLI run holds the
 * band or it already shows `next`. The install hint stays. A failing write
 * leaves the band as it was.
 */
async function apply(next: OnboardingState | undefined, notify: Notify, line?: string): Promise<void> {
	if (running !== undefined) return;
	try {
		if ((await notify.band()).state === next) return;
		let isChanged = false;
		await notify.setBand((b) => {
			isChanged = running === undefined && b.state !== next;
			return isChanged ? bandOf(next, line, b.cliMissing) : b;
		});
		if (!isChanged || next === undefined || next === 'working' || logged || notify.log === undefined) return;
		logged = true;
		notify.log(branded(`${HEADLINE[next]} · ${LOG_STEP[next]}`)).catch(() => undefined);
	} catch {
		// The band stays as it was.
	}
}

/**
 * Claims the CLI run for `task`: nothing else writes the band until `endTask`.
 * Returns the generation, which a run compares once its child exits to tell
 * whether a reset came meanwhile, or undefined (refused) while another run is
 * live, so sign-in and indexing never overlap. The caller puts up `working`.
 */
export function startTask(task: Task): number | undefined {
	if (running !== undefined) return undefined;
	buffer = '';
	running = task;
	return generation;
}

/** Ends the CLI run, whatever reset came meanwhile. */
export function endTask(): void {
	running = undefined;
}

/**
 * Records the git root of `cwd` (else `cwd` itself) as the repository whose
 * dismissal the band reads, and returns the git root, or null outside one.
 */
export async function rememberRepo(cwd: string, exists: (path: string) => Promise<boolean>): Promise<string | null> {
	const root = await gitRoot(cwd, exists);
	repoRoot = root ?? cwd;
	return root;
}

/** Whether a POSIX `/bin/sh` is present (Windows has none), asked once per load. */
async function hasShell(exists: (path: string) => Promise<boolean>): Promise<boolean> {
	shell ??= await exists('/bin/sh');
	return shell;
}

/**
 * Reads back the key the CLI stored, or undefined: never logged or shown.
 * A login `/bin/sh` reads `~/.profile`, where the CLI writes the key, whatever
 * the person's shell; the empty override keeps an inherited key from masking
 * it. A run that fails or runs past the timeout counts as no key. Only where
 * there is no `/bin/sh` (Windows: the engine exposes no OS) is the registry read.
 */
export async function storedKey(ports: Pick<OnboardingPorts, 'run' | 'exists'>): Promise<string | undefined> {
	try {
		const r = (await hasShell(ports.exists))
			? await ports.run(['/bin/sh', '-lc', 'printenv CONSTELLATION_ACCESS_KEY'], {
					env: { CONSTELLATION_ACCESS_KEY: '' },
					timeoutMs: READ_BACK_MS,
				})
			: await ports.run([REG, 'query', 'HKCU\\Environment', '/v', 'CONSTELLATION_ACCESS_KEY'], { timeoutMs: READ_BACK_MS });
		return r.exitCode === 0 ? parseStoredKey(r.stdout) : undefined;
	} catch {
		return undefined;
	}
}

/** The PATH a `CLI_LOOKUP` run printed, else undefined. */
export function parseShellPath(output: string): string | undefined {
	let found: string | undefined;
	for (const line of output.split('\n')) {
		if (line.startsWith('PATH=')) found = line.slice('PATH='.length).trim();
	}
	return found;
}

/** Where the CLI is (undefined when not found), and what its child's environment sets over the host's. */
export type CliLookup = { path: string | undefined; env: Record<string, string> };

/**
 * Finds the CLI the way a terminal would: a plain `/bin/sh` looks on the
 * host's PATH, then a login one on the PATH the profile sets. A CLI only the
 * login shell finds runs with that PATH before the host's, so its
 * `#!/usr/bin/env node` finds the same node. A path inside one of `untrusted`
 * (the session's directory and its git root) is a repository's file and
 * counts as not found. Never rejects.
 */
export async function cliPath(run: Run, untrusted: readonly string[]): Promise<CliLookup> {
	const look = async (flag: '-c' | '-lc') => {
		const r = await run(['/bin/sh', flag, CLI_LOOKUP], { timeoutMs: READ_BACK_MS });
		const path = r.exitCode === 0 ? parseCliPath(r.stdout) : undefined;
		const trusted = path !== undefined && untrusted.every((dir) => relativeTo(dir, absolute(path, dir)) === null);
		return { path: trusted ? path : undefined, PATH: parseShellPath(r.stdout) };
	};
	try {
		const host = await look('-c');
		if (host.path !== undefined) return { path: host.path, env: {} };
		const login = await look('-lc');
		if (login.path === undefined) return { path: undefined, env: {} };
		return { path: login.path, env: { PATH: [login.PATH, host.PATH].filter((p) => p !== undefined && p !== '').join(':') } };
	} catch {
		return { path: undefined, env: {} };
	}
}

/** A stored key found at session start, for the caller to set before the session goes on. */
export type FoundKey = { key: string; projectRoot: string | null };

/**
 * At session start with no key set: outside a git repository nothing runs. In
 * one, the stored key is read back. With none, and no usable key file either,
 * the band says not set up, and why the file was refused. Else the key and the
 * project root (null without a `constellation.json`, which then gets no ping)
 * return.
 */
export async function readStoredKeyAtStart(
	cwd: string,
	ports: Pick<OnboardingPorts, 'run' | 'exists'> & Notify,
): Promise<FoundKey | undefined> {
	if ((await rememberRepo(cwd, ports.exists)) === null) return undefined;
	const key = await storedKey(ports);
	if (key === undefined) {
		await apply(onboardingState({ configured: hasKeyFile(), stored: false }), ports, keyFileRefusal());
		return undefined;
	}
	return { key, projectRoot: await projectRoot(cwd, ports.exists) };
}

/**
 * Takes the band down, shows `toast` when given, and reloads the plugins on a
 * timer. The reload unloads this module, so nothing is chained after it.
 */
async function reloadPlugins(ports: OnboardingPorts, toast?: string): Promise<void> {
	buffer = '';
	await ports.setBand(() => NO_BAND).catch(() => undefined);
	if (toast !== undefined) ports.toast(toast);
	// `$.command.run` is refused inside a hook the turn waits on, so it always goes through the timer.
	ports.after(0, () => {
		ports.reload().catch(() => undefined);
	});
}

/**
 * Sets `key` for the session, shows `toast`, then reloads the plugins so the
 * MCP server starts with the key. A reload unloads the module and kills a
 * running child, so call it once a CLI run has ended (`endTask`).
 */
export async function connect(key: string, ports: OnboardingPorts, toast: string): Promise<void> {
	await ports.envSet(key);
	await reloadPlugins(ports, toast);
}

/** The API a `constellation.json` with no `apiUrl` reaches. */
const DEFAULT_API = 'https://api.constellationdev.io';

/**
 * True when the `constellation.json` in `root` leaves the API at the default
 * (the MCP server sends the access key to the one it names, and takes any
 * falsy `apiUrl` as the default). A file that cannot be read or parsed counts
 * as naming another.
 */
export async function usesDefaultApi(root: string, read: (path: string) => Promise<string>): Promise<boolean> {
	try {
		const config: unknown = JSON.parse(await read(`${root.replace(/\/$/, '')}/constellation.json`));
		if (!isRecord(config)) return false;
		return !config.apiUrl || (typeof config.apiUrl === 'string' && config.apiUrl.replace(/\/+$/, '') === DEFAULT_API);
	} catch {
		return false;
	}
}

/**
 * Pings the project at `root`, unless its `constellation.json` names an API
 * other than the default, which a repository chooses, so it is not pinged
 * unasked. Undefined when skipped or when anything throws. Never rejects.
 */
export async function pingProject(root: string, ports: Pick<OnboardingPorts, 'read' | 'mcp'>): Promise<CodeIntelEnvelope | undefined> {
	try {
		if (!(await usesDefaultApi(root, ports.read))) return undefined;
		return await codeIntel(ports.mcp, 'return await api.ping()', { cwd: root });
	} catch {
		return undefined;
	}
}

/**
 * After a stored key was set at session start, in the project at `root`: a
 * ping (`pingProject`) decides, and `observe` sees its answer first.
 * `AUTH_ERROR` means the server started before the key was set, so the
 * plugins reload; `PROJECT_NOT_INDEXED` (also sent for an unregistered
 * project) puts up the index button. Never rejects.
 */
export async function checkConnection(root: string, ports: OnboardingPorts, observe?: (envelope: CodeIntelEnvelope) => void): Promise<void> {
	try {
		const envelope = await pingProject(root, ports);
		if (envelope === undefined) return;
		try {
			observe?.(envelope);
		} catch {
			// What observes the ping never changes what the ping decides.
		}
		const code = envelope.error?.code;
		if (code === 'AUTH_ERROR') {
			// No toast: nothing is known to work. The agent's next AUTH_ERROR says sign in again.
			// A sign-in already running connects when it ends; a reload now would kill its child.
			if (running === undefined) await reloadPlugins(ports);
			return;
		}
		const next = onboardingState({ configured: true, code });
		if (next !== undefined) await apply(next, ports);
	} catch {
		// The band stays as it was.
	}
}

/**
 * Reads the agent's own code_intel answer `r`: an error that has a fix puts up
 * its state, and a success takes down a state an error put up. A run of the
 * CLI holds the band, and `MCP_UNAVAILABLE` (the server is not connected) and
 * a `CWD_NOT_INDEXED` that lists project roots (a monorepo) change nothing.
 * `configured` is whether the session has a key (`isConfigured`); with none,
 * `AUTH_ERROR` says "not signed in": the server then got no key.
 */
export async function observeCodeIntel(r: { deny?: string; text?: string; isError?: boolean }, configured: boolean, notify: Notify): Promise<void> {
	if (r.deny !== undefined || running !== undefined) return;
	const envelope = parseToolText(r.text, r.isError === true);
	if (envelope.success) {
		const { state } = await notify.band();
		if (state !== undefined && ERROR_STATES.has(state)) await apply(undefined, notify);
		return;
	}
	const error = envelope.error;
	if (error === undefined || error.code === 'MCP_UNAVAILABLE') return;
	const next = onboardingState({ configured, code: error.code, candidates: error.candidates });
	if (next !== undefined) await apply(next, notify, next === 'not-set-up' ? keyFileRefusal() : undefined);
}

/** What the band's buttons call beyond the session start's ports. */
export type ButtonPorts = OnboardingPorts & {
	/** Starts a child, as `$.process.spawn`: the loop over its pieces is its life. */
	spawn: (request: ProcessSpawnRequest) => AsyncIterable<ProcessSpawnChunk>;
	/** The session's working directory. */
	cwd: () => Promise<string>;
};

/** A claimed CLI run: the generation it started in, the CLI it runs, what its environment sets and the state the band showed before. */
type Claim = { gen: number; cli: string; env: Record<string, string>; prior: OnboardingState | undefined };

/**
 * Claims the band for `task` before anything is awaited, so a second press
 * is refused at once, puts up `working`, then finds the CLI. Undefined when a
 * run is live, when a reset came during the lookup (the claim is released), or
 * when no CLI is found: the band then goes back to what it showed and says how
 * to install it, and nothing is spawned.
 */
async function claim(task: Task, ports: ButtonPorts): Promise<Claim | undefined> {
	const gen = startTask(task);
	if (gen === undefined) return undefined;
	let prior: OnboardingState | undefined;
	await ports
		.setBand((b) => {
			prior = b.state;
			return { state: 'working', task };
		})
		.catch(() => undefined);
	const { path, env } = await ports
		.cwd()
		.then(async (cwd) => cliPath(ports.run, [cwd, (await gitRoot(cwd, ports.exists)) ?? cwd]))
		.catch((): CliLookup => ({ path: undefined, env: {} }));
	if (path !== undefined && generation === gen) return { gen, cli: path, env, prior };
	endTask();
	if (generation === gen) await ports.setBand(() => bandOf(prior, undefined, true)).catch(() => undefined);
	return undefined;
}

/**
 * Reads a CLI run's child to its end, both streams into `buffer`, and writes
 * the band when its latest line changes: that line and, for a sign-in, the
 * address it asks to be opened, from complete lines only. False when the child
 * could not start. What it prints after a reset is not kept: the band it was
 * for is gone.
 */
async function follow(start: () => AsyncIterable<ProcessSpawnChunk>, gen: number, task: Task, notify: Pick<OnboardingPorts, 'setBand'>): Promise<boolean> {
	try {
		for await (const { text } of start()) {
			if (generation !== gen) continue;
			const was = lastLine(buffer);
			buffer += text;
			const line = lastLine(buffer);
			if (line === was) continue;
			const url = task === 'auth' ? manualUrl(buffer.slice(0, buffer.lastIndexOf('\n') + 1)) : undefined;
			await notify
				.setBand(() => ({ state: 'working', task, ...(line === undefined ? {} : { detail: line }), ...(url === undefined ? {} : { url }) }))
				.catch(() => undefined);
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * The Sign in button: runs `constellation auth` with the inherited key
 * emptied, so the CLI neither reuses nor asks to replace it, then reads the
 * stored key back. A new key connects; anything else (the exit code is not
 * read) says the sign-in failed. The run holds the band until that is
 * decided, and the plugins reload only after the child has exited, since a
 * reload kills it. A run that outlives a reset acts on nothing.
 */
export async function startSignIn(ports: ButtonPorts): Promise<void> {
	const claimed = await claim('auth', ports);
	if (claimed === undefined) return;
	const { gen, cli, env } = claimed;
	const before = await storedKey(ports);
	if (generation !== gen) {
		endTask();
		return;
	}
	void (async () => {
		let after: string | undefined;
		let root: string | null | undefined;
		try {
			const started = await follow(
				// Never through a login shell: its profile would export the stored key again over the empty one.
				() => ports.spawn({ argv: [cli, 'auth'], env: { ...env, CONSTELLATION_ACCESS_KEY: '', NO_COLOR: '1' } }),
				gen,
				'auth',
				ports,
			);
			if (started && generation === gen) after = await storedKey(ports);
			if (after !== undefined && after !== before) {
				root = await ports
					.cwd()
					.then((cwd) => projectRoot(cwd, ports.exists))
					.catch(() => undefined);
			}
		} finally {
			endTask();
		}
		if (generation !== gen) return;
		if (after !== undefined && after !== before) {
			try {
				await connect(after, ports, root === null ? CONNECTED_NO_PROJECT : CONNECTED);
				return;
			} catch {
				// The key could not be set: the sign-in failed.
			}
		}
		await apply('sign-in-again', ports, lastLine(buffer) ?? AUTH_IN_TERMINAL);
	})();
}

/**
 * The Index button: runs `constellation index --wait` in the project root,
 * then a ping decides (the exit code is not read). Only a successful ping
 * takes the band down. An error with a state of its own puts it up (a
 * rejected key says sign in again; not registered when the CLI said so);
 * anything else stays not indexed. The run holds the band until the ping
 * answers. A run that outlives a reset acts on nothing.
 */
export async function startIndex(ports: ButtonPorts): Promise<void> {
	const claimed = await claim('index', ports);
	if (claimed === undefined) return;
	const { gen, cli, env, prior } = claimed;
	const root = await ports
		.cwd()
		.then((cwd) => projectRoot(cwd, ports.exists))
		.catch(() => null);
	if (root === null || generation !== gen) {
		endTask();
		if (generation === gen) await apply(prior, ports, INDEX_IN_PROJECT);
		return;
	}
	void (async () => {
		let ping: CodeIntelEnvelope | undefined;
		try {
			await follow(() => ports.spawn({ argv: [cli, 'index', '--wait'], cwd: root, env: { ...env, NO_COLOR: '1' } }), gen, 'index', ports);
			if (generation === gen) ping = await codeIntel(ports.mcp, 'return await api.ping()', { cwd: root });
		} finally {
			endTask();
		}
		if (generation !== gen) return;
		if (ping?.success === true) {
			buffer = '';
			await apply(undefined, ports);
			ports.toast('Indexed this project');
			return;
		}
		const code = ping?.error?.code;
		await apply(onboardingState({ configured: true, code, notRegistered: NOT_REGISTERED_OUTPUT.test(buffer) }) ?? 'not-indexed', ports, lastLine(buffer));
	})();
}

/** The second spelling of the ports, for the band's buttons; the first is the session start's in `command.ts`. */
function portsOf($: EngineInterface): ButtonPorts {
	return {
		spawn: (request) => $.process.spawn(request),
		cwd: () => $.session.cwd(),
		run: (argv, init) => $.process.run(argv, init),
		exists: (p) => $.fs.exists(p),
		read: (p) => $.fs.read(p),
		envSet: (key) => $.env.set('CONSTELLATION_ACCESS_KEY', key),
		after: (ms, fn) => {
			$.clock.after(ms, fn);
		},
		mcp: { connect: (s) => $.mcp.connect(s), call: (s, t, a) => $.mcp.call(s, t, a) },
		reload: () => $.command.run({ command: 'reload-plugins' }),
		toast: (text) => $.ui.toast(text),
		band: () => read($, BAND),
		setBand: (change) => update($, BAND, change),
		log: async (text) => {
			if (!canDraw(await $.session.surfaces())) $.ui.log(text);
		},
	};
}

/** The store key of a repository's dismissed state. */
function dismissalKey(repo: string): string {
	return `onboarding-dismissed:${repo}`;
}

const TONE: Readonly<Record<OnboardingState, Tone>> = {
	'not-set-up': onboarding.notSetUp,
	'sign-in-again': onboarding.failed,
	'no-project': onboarding.notSetUp,
	'not-registered': onboarding.failed,
	'not-indexed': onboarding.notSetUp,
	working: onboarding.pending,
};

const HEADLINE: Readonly<Record<Exclude<OnboardingState, 'working'>, string>> = {
	'not-set-up': 'Not signed in',
	'sign-in-again': 'Sign-in failed',
	'no-project': 'Not set up for this project',
	'not-registered': "This project isn't registered",
	'not-indexed': "This project hasn't been indexed yet",
};

/** What the band draws and what its buttons do. */
export type BandView = {
	state: OnboardingState;
	tint: Scheme;
	/** The CLI's latest output line, or what to do next. */
	detail?: string;
	/** The CLI run behind `working`. */
	task?: Task;
	/** The address a sign-in asks to be opened when no browser opened. */
	url?: string;
	/** The last press found no CLI: how to install it shows above the buttons. */
	cliMissing?: boolean;
	/** No `/bin/sh` runs here (Windows): the band names the command to run in a terminal instead of a button. */
	noShell?: boolean;
	dismiss: () => void;
	signIn: () => void;
	index: () => void;
};

/**
 * The band for a state: a badge and headline, the steps for states a button
 * cannot fix (a command to run in a terminal and a link), the CLI's latest
 * line, then the buttons, Dismiss left and the fix rightmost. A running CLI
 * gets no buttons.
 */
export function band(el: ElementTable, view: BandView): RenderElement {
	const tone = forTheme(TONE[view.state], view.tint);
	const headline =
		view.state === 'working' ? (view.task === 'index' ? 'Indexing this project' : 'Signing in') : HEADLINE[view.state];
	const rows: RenderElement[] = [
		el.Text({ wrap: 'truncate', children: [brandMark(el, view.tint), ' · ', badge(el, '', tone), ' ', el.Text({ weight: 'semibold', children: headline })] }),
	];
	if (view.state === 'no-project') {
		rows.push(el.Text({ children: 'Run const init in a terminal, with the project ID from the web app:' }), el.Link({ href: WEB_APP }));
	}
	if (view.state === 'not-registered') {
		rows.push(el.Text({ children: 'Check projectId in constellation.json against the web app:' }), el.Link({ href: WEB_APP }));
	}
	if (view.detail !== undefined) {
		// Under "not signed in" the line is why the key file was refused, which ends on the fix; elsewhere it is mostly CLI output.
		rows.push(el.Text({ dimColor: true, wrap: view.state === 'not-set-up' ? 'wrap' : 'truncate', children: view.detail }));
	}
	if (view.url !== undefined) rows.push(el.Link({ href: view.url, label: view.url }));
	// A run passes on its own, so it is never dismissed: a dismissal would hide every later run.
	if (view.state === 'working') return el.Box({ flexDirection: 'column', children: rows });
	const dismiss = { key: 'onboarding-dismiss', label: 'Dismiss', onPress: view.dismiss };
	const signsIn = view.state === 'not-set-up' || view.state === 'sign-in-again';
	if (view.noShell === true && (signsIn || view.state === 'not-indexed')) {
		rows.push(el.Text({ children: signsIn ? AUTH_IN_TERMINAL : INDEX_IN_PROJECT }));
	}
	const action =
		view.noShell === true
			? undefined
			: signsIn
				? { key: 'onboarding-sign-in', label: 'Sign in', onPress: view.signIn }
				: view.state === 'not-indexed'
					? { key: 'onboarding-index', label: 'Index this project', onPress: view.index }
					: undefined;
	if (action !== undefined && view.cliMissing === true) {
		rows.push(el.Text({ children: `Install the Constellation CLI, then press ${action.label} again: ${INSTALL_COMMAND}` }), el.Link({ href: INSTALL_DOCS }));
	}
	rows.push(
		action === undefined
			? el.Box({ flexDirection: 'row', justifyContent: 'flex-end', children: [el.Button(dismiss)] })
			: buttonRow(el, dismiss, action),
	);
	return el.Box({ flexDirection: 'column', children: rows });
}

/**
 * The color scheme now, with the clock it was read at. The theme row is read at
 * most once a second (`THEME_MS`), so a running CLI's redraws read it once.
 */
async function readTint($: EngineInterface): Promise<{ now: number; tint: Scheme }> {
	const now = await $.clock.now();
	if (theme === undefined || now - theme.readAt > THEME_MS) {
		try {
			theme = { value: (await $.config.list()).find((r) => r.key === 'theme')?.value, readAt: now };
		} catch {
			// The default colors, until a read succeeds.
		}
	}
	return { now, tint: scheme(theme?.value) };
}

/** True when a lower mod drew nothing: core's own drawing, or a container with no children. */
function isEmpty(element: RenderElement): boolean {
	if (element.type === 'engine') return true;
	if (element.type !== 'Box' && element.type !== 'Text') return false;
	const children: unknown = element.props?.children;
	return children === undefined || (Array.isArray(children) && children.length === 0);
}

/**
 * The onboarding band above the prompt. Draws what `$.state` holds (the
 * `band` key, else the `freshness` line), so a write redraws it and a reload
 * keeps it; a repository whose stored dismissal equals the current state
 * passes, so a new, different error shows the band again. The dismissal is
 * read once and the theme at most once a second, so a running CLI's redraws
 * read neither.
 */
export function registerOnboarding(on: On): void {
	generation += 1;
	running = undefined;
	buffer = '';
	logged = false;
	repoRoot = undefined;
	shell = undefined;
	dismissal = undefined;
	theme = undefined;

	on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
		if (e.props.hasSurvey) return next(e);
		const current = await read($, BAND);
		// A run this load never started is one a reload ended with its child: its band shows nothing.
		const shown = current.state === 'working' && running === undefined ? undefined : current.state;
		if (shown === undefined) {
			// With `showFreshness` off a line the state still holds is not drawn.
			if (!showsFreshness()) return next(e);
			// A fresh index reads nothing; the line draws only while no onboarding state exists.
			const view = await read($, FRESHNESS);
			if (view === null) return next(e);
			const { now, tint } = await readTint($);
			const below = await next(e);
			const el = $.ui.resolve(e);
			const line = freshnessBand(el, view, tint, now);
			return isEmpty(below) ? line : el.Box({ flexDirection: 'column', children: [line, below] });
		}
		const key = dismissalKey(repoRoot ?? (await $.session.cwd()));
		if (dismissal?.key !== key) {
			try {
				dismissal = { key, value: await $.store.get(key) };
			} catch {
				// The store is unavailable: the band shows, and the next draw reads again.
			}
		}
		if (dismissal?.key === key && dismissal.value === shown) return next(e);
		const { tint } = await readTint($);
		const noShell = !(await hasShell((p) => $.fs.exists(p)));
		const { detail, task, url, cliMissing } = current;
		return band($.ui.resolve(e), {
			state: shown,
			tint,
			...(detail === undefined ? {} : { detail }),
			...(task === undefined ? {} : { task }),
			...(url === undefined ? {} : { url }),
			...(cliMissing === true ? { cliMissing } : {}),
			...(noShell ? { noShell } : {}),
			dismiss: async () => {
				dismissal = { key, value: shown };
				try {
					await $.store.set(key, shown);
				} catch {
					// Kept for this session only: the next one shows the band again.
				}
				// The dismissal is this module's copy of the store, not state: only a redraw shows it.
				$.ui.invalidate('ui.render');
			},
			signIn: () => startSignIn(portsOf($)),
			index: () => startIndex(portsOf($)),
		});
	});
}

/**
 * Starts the onboarding over for a new conversation (`/clear`, `/resume`,
 * `/branch`), with `resetBand` for what it shows. A CLI run still going keeps
 * `running`: its loop clears it when the child exits, so sign-in and indexing
 * never overlap, and the changed generation tells it not to act on what it finds.
 */
export function resetOnboarding(): void {
	generation += 1;
	buffer = '';
	logged = false;
}

/**
 * The band a new conversation starts with: not set up and no project stay,
 * since they describe the process and the repository, not the conversation;
 * the install hint goes. The `session.end` hook writes it with `update`.
 */
export function resetBand(band: Band): Band {
	return band.state === 'not-set-up' || band.state === 'no-project' ? bandOf(band.state, band.detail) : NO_BAND;
}
