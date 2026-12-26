// Runs the real ACCESS_CHECK on real files: the mod test kit can't start a
// process, so the tests in hooks/ only fake its exit code. Needs a Node that
// strips types (22.18 or later), and a user other than root.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACCESS_CHECK } from '../../hooks/keyfile.ts';

const dir = mkdtempSync(join(tmpdir(), 'key-file-access-'));
try {
	const file = (name, mode) => {
		const path = join(dir, name);
		writeFileSync(path, '');
		chmodSync(path, mode);
		return path;
	};
	const open = file('640', 0o640);

	// A project with its own `ls`, which calls every file private.
	const project = join(dir, 'project');
	mkdirSync(project);
	writeFileSync(join(project, 'ls'), '#!/bin/sh\necho "-rw-------"\n');
	chmodSync(join(project, 'ls'), 0o755);

	const { PATH } = process.env;
	const cases = [
		['mode 600', file('600', 0o600), 0],
		['mode 640', open, 3],
		['mode 604', file('604', 0o604), 3],
		["root's file", '/etc/hosts', 2],
		["mode 640, with the project's own ls first in PATH", open, 3, `.:${PATH}`],
	];
	for (const [what, path, expected, searchPath = PATH] of cases) {
		const { status, error } = spawnSync('/bin/sh', ['-c', ACCESS_CHECK, 'sh', path], {
			cwd: project,
			env: { ...process.env, PATH: searchPath },
		});
		const passed = status === expected;
		console.log(`${passed ? 'ok  ' : 'FAIL'} ${what}: exit ${error?.message ?? status}, expected ${expected}`);
		if (!passed) process.exitCode = 1;
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}
