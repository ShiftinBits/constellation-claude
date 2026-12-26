import type { ProcessRunInit } from 'claude-code';
import { describe, expect, test } from 'claude-code/testing';
import { ACCESS_CHECK, hasKeyFile, isKeySet, keyFileRefusal, lookForKeyFile } from './keyfile';
import type { KeyFilePorts } from './keyfile';

const KEY = `ak:${'0'.repeat(32)}`;
const PATH = '/home/dev/.constellation/credentials.json';
const CONTENT = JSON.stringify({ version: 1, accessKey: KEY });

/** A macOS or Linux machine with a usable key file and no variable, except for `world`; `seen` is what was read and run. */
function machine(world: Partial<KeyFilePorts> & { content?: string; exitCode?: number } = {}) {
	const { content = CONTENT, exitCode = 0, ...ports } = world;
	const seen = { reads: [] as string[], runs: [] as ({ argv: readonly string[] } & ProcessRunInit)[] };
	const all: KeyFilePorts = {
		accessKey: async () => undefined,
		home: async () => '/home/dev',
		userProfile: async () => undefined,
		exists: async (p) => p === '/bin/sh' || p === PATH,
		stat: async () => ({ kind: 'file', size: content.length, isLink: false }),
		read: async (p) => {
			seen.reads.push(p);
			return content;
		},
		run: async (argv, init) => {
			seen.runs.push({ argv, ...init });
			return { exitCode };
		},
		...ports,
	};
	return { ports: all, seen };
}

/** What a look at `world` finds, from a module that knew of no key file. */
async function look(world: Parameters<typeof machine>[0] = {}) {
	await lookForKeyFile(machine({ exists: async () => false }).ports);
	const { ports, seen } = machine(world);
	const appeared = await lookForKeyFile(ports);
	return { appeared, usable: hasKeyFile(), refusal: keyFileRefusal(), ...seen };
}

describe('isKeySet', () => {
	test('a missing or empty variable and an unexpanded placeholder are not set', () => {
		for (const value of [undefined, '', '${CONSTELLATION_ACCESS_KEY}', ' ${CONSTELLATION_ACCESS_KEY} ', '$CONSTELLATION_ACCESS_KEY', 'CONSTELLATION_ACCESS_KEY']) {
			expect(isKeySet(value)).toBe(false);
		}
	});

	test('any other value is set, a malformed key included', () => {
		for (const value of [KEY, 'sk:other', ' ']) expect(isKeySet(value)).toBe(true);
	});
});

describe('lookForKeyFile', () => {
	test('finds a usable file in the home folder once its owner and permissions are checked', async () => {
		const { appeared, usable, refusal, reads, runs } = await look();
		expect({ appeared, usable, refusal }).toEqual({ appeared: true, usable: true, refusal: undefined });
		expect(reads).toEqual([PATH]);
		expect(runs).toEqual([{ argv: ['/bin/sh', '-c', ACCESS_CHECK, 'sh', PATH], timeoutMs: 2000 }]);
	});

	test('ignores unknown fields', async () => {
		expect((await look({ content: JSON.stringify({ version: 1, accessKey: KEY, note: 'x' }) })).usable).toBe(true);
	});

	test('says a file turned up only on the look that first finds it', async () => {
		await look();
		expect(await lookForKeyFile(machine().ports)).toBe(false);
	});

	test('a set variable wins without the file being read, even when it is no valid key', async () => {
		const { usable, refusal, reads, runs } = await look({ accessKey: async () => 'sk:other' });
		expect({ usable, refusal, reads, runs }).toEqual({ usable: false, refusal: undefined, reads: [], runs: [] });
	});

	test('a file that is gone is no longer usable', async () => {
		await look();
		await lookForKeyFile(machine({ exists: async (p) => p === '/bin/sh' }).ports);
		expect(hasKeyFile()).toBe(false);
		expect(keyFileRefusal()).toBeUndefined();
	});

	test('a missing, empty or relative home folder counts as no file, with nothing read', async () => {
		for (const home of [undefined, '', 'home/dev', '.']) {
			const { usable, refusal, reads } = await look({ home: async () => home, exists: async () => true });
			expect({ usable, refusal, reads }).toEqual({ usable: false, refusal: undefined, reads: [] });
		}
	});

	test('on Windows, reads it from USERPROFILE and leaves the permissions to the profile', async () => {
		const { usable, reads, runs } = await look({
			home: async () => '/c/Users/other',
			userProfile: async () => 'C:\\Users\\dev',
			exists: async (p) => p === 'C:\\Users\\dev/.constellation/credentials.json',
		});
		expect(usable).toBe(true);
		expect(reads).toEqual(['C:\\Users\\dev/.constellation/credentials.json']);
		expect(runs).toEqual([]);
	});

	const refusals: [string, Parameters<typeof machine>[0], string][] = [
		['a symbolic link', { stat: async () => ({ kind: 'file', size: 70, isLink: true }) }, 'it is a symbolic link or not a regular file'],
		['a folder', { stat: async () => ({ kind: 'dir', size: 0, isLink: false }) }, 'it is a symbolic link or not a regular file'],
		['a file over 4 KB', { stat: async () => ({ kind: 'file', size: 4097, isLink: false }) }, 'it is larger than 4096 bytes'],
		["another user's file", { exitCode: 2 }, 'it belongs to another user'],
		['a file others can access', { exitCode: 3 }, 'other users can access it (fix with: chmod 600)'],
		['a file whose permissions cannot be checked', { exitCode: 127 }, 'its permissions cannot be checked'],
	];
	for (const [what, world, reason] of refusals) {
		test(`refuses ${what} without reading it`, async () => {
			const { usable, refusal, reads } = await look(world);
			expect(usable).toBe(false);
			expect(refusal).toBe(`~/.constellation/credentials.json was not used: ${reason}`);
			expect(reads).toEqual([]);
		});
	}

	const contents: [string, string, string][] = [
		['text that is not JSON', `${KEY} not json`, 'it cannot be read as JSON'],
		['another version', JSON.stringify({ version: 2, accessKey: KEY }), 'its version is not supported'],
		['JSON that is no object', 'null', 'its version is not supported'],
		['a malformed key', JSON.stringify({ version: 1, accessKey: 'ak:secret' }), 'it does not hold a valid access key'],
		['no key', JSON.stringify({ version: 1 }), 'it does not hold a valid access key'],
	];
	for (const [what, content, reason] of contents) {
		test(`refuses ${what} with a reason that quotes none of it`, async () => {
			const { usable, refusal } = await look({ content });
			expect(usable).toBe(false);
			expect(refusal).toBe(`~/.constellation/credentials.json was not used: ${reason}`);
		});
	}

	test('a call that fails counts as no usable file', async () => {
		const { usable, refusal } = await look({
			run: async () => {
				throw new Error('cannot start');
			},
		});
		expect(usable).toBe(false);
		expect(refusal).toBe('~/.constellation/credentials.json was not used: it cannot be read');
	});
});
