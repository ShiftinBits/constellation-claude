import type { FsStat, ProcessRunInit, ProcessRunResult } from 'claude-code';

/** The key file as shown to the person; never the expanded path. */
const LABEL = '~/.constellation/credentials.json';
const VERSION = 1;
const MAX_BYTES = 4096;
/** The access key format the CLI writes: `ak:` and 32 hex digits. */
export const KEY_PATTERN = /^ak:[0-9a-f]{32}$/i;
const CHECK_MS = 2000;

/** What a host that does not expand variables passes on: `${NAME}`, or this variable's name with or without `$`. */
const PLACEHOLDER = /^\s*(?:\$\{[^}]*\}|\$?CONSTELLATION_ACCESS_KEY)\s*$/;

/**
 * Exits 0 when the file is this user's and no one else can access it, 2 for
 * another owner and 3 for open permissions: `$.fs.stat` tells neither. It
 * runs in the project folder, so the system's folders come first in `PATH`:
 * after a relative entry, the project's own `ls` would run.
 */
export const ACCESS_CHECK = `PATH="/bin:/usr/bin:$PATH"; [ -O "$1" ] || exit 2; case "$(ls -ld "$1")" in -???------*) ;; *) exit 3 ;; esac`;
const ACCESS_REFUSAL: Readonly<Record<number, string>> = {
	2: 'it belongs to another user',
	3: 'other users can access it (fix with: chmod 600)',
};

/** What reading the key file calls. A handler spells each in a closure, since validate follows `$` only there. */
export type KeyFilePorts = {
	/** `$.env.get('CONSTELLATION_ACCESS_KEY')`. */
	accessKey: () => Promise<string | undefined>;
	/** `$.env.get('HOME')`: the home folder on macOS and Linux, as Node's `os.homedir()` has it. */
	home: () => Promise<string | undefined>;
	/** `$.env.get('USERPROFILE')`: the same on Windows. */
	userProfile: () => Promise<string | undefined>;
	exists: (path: string) => Promise<boolean>;
	stat: (path: string) => Promise<Pick<FsStat, 'kind' | 'size' | 'isLink'>>;
	read: (path: string) => Promise<string>;
	run: (argv: readonly string[], init: ProcessRunInit) => Promise<Pick<ProcessRunResult, 'exitCode'>>;
};

/**
 * What the last look at the key file found: whether it holds a usable key, and
 * why it was refused. The key itself is not kept, and never goes into the
 * session's environment: the MCP server sends a key from there to any address
 * a project names, but one from the file only to an address the user trusts.
 */
let found: { usable: boolean; refusal?: string } = { usable: false };

/** True when the variable holds a value of its own, which then wins over the key file, even when it is no valid key. */
export function isKeySet(accessKey: string | undefined): boolean {
	return !!accessKey && !PLACEHOLDER.test(accessKey);
}

/** Whether the last look found a usable key file. */
export function hasKeyFile(): boolean {
	return found.usable;
}

/** Why the last look refused the key file, for the person to read; undefined when it was usable or missing. */
export function keyFileRefusal(): string | undefined {
	return found.refusal === undefined ? undefined : `${LABEL} was not used: ${found.refusal}`;
}

/**
 * Looks at the key file again, unless the variable is set, and returns whether
 * a usable one has turned up since the last look. Never rejects.
 */
export async function lookForKeyFile(ports: KeyFilePorts): Promise<boolean> {
	const had = found.usable;
	try {
		found = isKeySet(await ports.accessKey()) ? { usable: false } : await readKeyFile(ports);
	} catch {
		found = { usable: false, refusal: 'it cannot be read' };
	}
	return found.usable && !had;
}

async function readKeyFile(ports: KeyFilePorts): Promise<typeof found> {
	const refuse = (refusal: string) => ({ usable: false, refusal });
	// Only Windows has no `/bin/sh`: the engine exposes no OS on every supported version.
	const posix = await ports.exists('/bin/sh');
	const home = await (posix ? ports.home() : ports.userProfile());
	// A relative home would resolve against the working directory, which the project controls.
	if (home === undefined || !(posix ? /^\// : /^[A-Za-z]:[\\/]/).test(home)) return { usable: false };
	const path = `${home.replace(/[\\/]+$/, '')}/.constellation/credentials.json`;
	if (!(await ports.exists(path))) return { usable: false };

	const { kind, size, isLink } = await ports.stat(path);
	if (isLink || kind !== 'file') return refuse('it is a symbolic link or not a regular file');
	if (size > MAX_BYTES) return refuse(`it is larger than ${MAX_BYTES} bytes`);
	// Windows relies on the user profile's default permissions.
	if (posix) {
		const { exitCode } = await ports.run(['/bin/sh', '-c', ACCESS_CHECK, 'sh', path], { timeoutMs: CHECK_MS });
		if (exitCode !== 0) return refuse(ACCESS_REFUSAL[exitCode] ?? 'its permissions cannot be checked');
	}

	let data: unknown;
	try {
		data = JSON.parse(await ports.read(path));
	} catch {
		// The error can quote the content, so it is not passed on.
		return refuse('it cannot be read as JSON');
	}
	const { version, accessKey } = (data ?? {}) as Record<string, unknown>;
	if (version !== VERSION) return refuse('its version is not supported');
	if (typeof accessKey !== 'string' || !KEY_PATTERN.test(accessKey)) return refuse('it does not hold a valid access key');
	return { usable: true };
}
