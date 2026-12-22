/**
 * Runs the browser tests in Ardia, through its command line tool, instead of in a browser
 * that Playwright starts:
 *
 *   npm run test:ardia                        every spec file
 *   npm run test:ardia -- live lab/shapes     the files whose path has one of these in it
 *   npm run test:ardia -- -g "is scrolled"    the tests whose name has this in it
 *   npm run test:ardia -- ../try/lab/a.spec.ts    a spec file from anywhere, named in full
 *
 * The spec files are the ones Playwright runs. Each is bundled with playwright.ts, next to this
 * file, in the place of `@playwright/test`, and run as scripts of `ardia browse script`: in
 * a tab of its own, in the background of the Ardia that is running.
 *
 * It ends with 0 when every test passed, and with 1 when one failed, when a spec file could
 * not be loaded, or when there was nothing to run: a name that is mistyped is not a run that
 * went well. Also with 1 when a site is already served, by something that was started before
 * the site was last built. 2 is for an Ardia that can not be reached, and a run that is
 * interrupted ends the way the signal has it, having closed its tabs and stopped what it started.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { constants } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { build } from 'vite';
import type { Options, Result, Told } from './playwright.ts';

const root = resolve(import.meta.dirname, '../..');
const shim = join(import.meta.dirname, 'playwright.ts');
/** a name of its own, so that the tests have tabs that nothing else works in, nor another run */
const session = `svelte-dnd-list-tests-${process.pid}`;
/** and a folder of its own for what it writes, so that two runs do not read each other's files */
const out = join(root, '.svelte-kit/ardia', session);
/** what Ardia gives a script at most, and how long before that a script is to be over by itself */
const SCRIPT_TIME = 10 * 60_000;
const SCRIPT_MARGIN = 15_000;

// the same sites as Playwright tests, see playwright.config.ts
const port = Number(process.env.PW_PORT ?? 4173);
const baseURL = process.env.PW_BASE_URL ?? `http://127.0.0.1:${port}/svelte-dnd-list/`;
const labPort = Number(process.env.PW_LAB_PORT ?? 4174);
const labURL = process.env.PW_LAB_URL ?? `http://127.0.0.1:${labPort}/`;
const lab = 'npx vite --config tests/lab/vite.config.ts';

const sites = [
	{
		url: baseURL,
		command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
		// docs/ is checked in, a test run should not rewrite it
		env: { PAGES_DIR: '.svelte-kit/test-pages' }
	},
	{
		url: labURL,
		command: `${lab} build && ${lab} preview --host 127.0.0.1 --port ${labPort} --strictPort`,
		env: {}
	}
];

/** Say what is wrong with how the run was asked for, and end it */
function mistaken(message: string): never {
	console.error(message);
	process.exit(1);
}

const args = process.argv.slice(2);
const flag = args.indexOf('-g');
const grep = flag < 0 ? undefined : args.splice(flag, 2)[1];
if (flag >= 0 && grep === undefined)
	mistaken('-g is to be followed by a part of the name of a test');

const ours = ['tests', 'tests/lab'].flatMap((folder) =>
	readdirSync(join(root, folder))
		.filter((name) => name.endsWith('.spec.ts'))
		.map((name) => `${folder}/${name}`)
);

/**
 * The spec files an argument stands for: the one it names in full, wherever that is, or else
 * the ones of the project that have it in their path
 */
function named(arg: string): string[] {
	if (arg.endsWith('.spec.ts') && existsSync(resolve(arg))) {
		const inside = relative(root, resolve(arg));
		return [ours.includes(inside) ? inside : resolve(arg)];
	}
	return ours.filter((file) => file.includes(arg));
}

for (const arg of args) {
	if (!named(arg).length) mistaken(`No spec file is called ${arg} or has that in its path`);
}
const specs = args.length ? [...new Set(args.flatMap(named))] : ours;

/** Set once the run is told to end, by Ctrl-C or by `kill`: the signal that said so */
let interrupted: NodeJS.Signals | undefined;
/** the script that is running */
let script: ChildProcess | undefined;

class Interrupted extends Error {}
class Unreachable extends Error {}
class Outdated extends Error {}

/** Go no further when the run was told to end */
function carryOn(): void {
	if (interrupted) throw new Interrupted(interrupted);
}

/**
 * A script is not cut down when the run is interrupted. What became of the command it was in
 * the middle of would be anybody's guess, a tab that was being opened just then could be one
 * that nobody can close any more, and the script has things to put away before it goes. So the
 * scripts ask here whether the run goes on, a few times a second, and come to an end by
 * themselves when it does not, or when there is nobody here to answer. See `watch` in
 * playwright.ts.
 */
const control = createServer((_, response) => response.end(interrupted ? 'stop' : 'go'));
await new Promise<void>((done) => control.listen(0, '127.0.0.1', done));
control.unref();
/** where the scripts ask, for as long as asking works */
let controlURL: string | undefined =
	`http://127.0.0.1:${(control.address() as AddressInfo).port}/run`;

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
	process.on(signal, () => {
		// asked a second time, the script is not waited for
		if (interrupted) script?.kill('SIGINT');
		interrupted ??= signal;
		// neither is one that has not come to its end after a while: it may be stuck
		setTimeout(() => script?.kill('SIGINT'), 5000).unref();
	});
}

interface Answered {
	status: number | null;
	/** what the command printed, as it is */
	text: string;
	/** what it answered: every command is asked to answer in JSON */
	success: boolean;
	data: unknown;
	error: string;
}

/** Run a command of `ardia browse` in the session of the tests */
function ardia(command: string[], timeout = 60_000, scripted = false): Promise<Answered> {
	return new Promise((done) => {
		const child = spawn('ardia', ['browse', ...command, '--json'], {
			cwd: root,
			// in a process group of its own, out of the way of Ctrl-C, which a terminal sends to
			// every process of the run: how a command ends is decided here
			detached: true,
			stdio: ['ignore', 'pipe', 'pipe'],
			env: { ...process.env, AGENT_BROWSER_SESSION: session }
		});
		// a command that takes too long is interrupted, which is what it ends at once for
		const timer = setTimeout(() => child.kill('SIGINT'), timeout);
		let printed = '';
		let complained = '';
		child.stdout.setEncoding('utf8').on('data', (chunk: string) => (printed += chunk));
		child.stderr.setEncoding('utf8').on('data', (chunk: string) => (complained += chunk));
		if (scripted) script = child;

		const end = (status: number | null) => {
			clearTimeout(timer);
			if (script === child) script = undefined;

			const text = `${printed}${complained}`.trim();
			// the answer is one line of what was printed, which may not be all of it
			for (const line of printed.split('\n')) {
				try {
					const { success, data, error } = JSON.parse(line) as Partial<Answered>;
					if (typeof success !== 'boolean') continue;
					return done({ status, text, success, data, error: error ?? '' });
				} catch {
					// not the answer
				}
			}
			done({ status, text, success: false, data: undefined, error: text });
		};
		child.on('error', (error) => {
			complained += String(error);
			end(null);
		});
		child.on('close', end);
	});
}

/** Open a tab, which tells whether Ardia can be reached. The tests then run in it. */
async function connect(): Promise<string | undefined> {
	const { status, error, data } = await ardia(['open', 'about:blank']);
	if (status !== 0) throw new Unreachable(error);
	return (data as { tabId?: string } | undefined)?.tabId;
}

/**
 * Close the tabs of the session. The tab of the tests is emptied first, whatever the last
 * script left in it: Ardia keeps the page of such a tab alive after the tab is closed, see
 * `prepare` in playwright.ts. With a script still at it, this waits for that script.
 */
async function shut(): Promise<Answered> {
	await ardia(['open', 'about:blank'], 10_000);
	return ardia(['close']);
}

async function answers(url: string): Promise<boolean> {
	try {
		return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
	} catch {
		return false;
	}
}

/**
 * Whether what serves a site was started before the site was last built. The preview of
 * SvelteKit only knows the files that were there when it started. Its pages are the new ones,
 * the scripts they ask for are not found, and every test would wait for a page that never
 * comes to life.
 */
async function outdated(url: string): Promise<boolean> {
	try {
		const page = await (await fetch(url, { signal: AbortSignal.timeout(5000) })).text();
		const scripts = [...page.matchAll(/["'(]([^"'()\s]+\.js)["')]/g)].map((match) => match[1]);

		for (const script of new Set(scripts)) {
			const { status } = await fetch(new URL(script, url), {
				signal: AbortSignal.timeout(5000)
			});
			if (status === 404) return true;
		}
	} catch {
		// not something this can tell, then
	}
	return false;
}

/** what this run started and has to stop */
const servers: ChildProcess[] = [];

/** Build and serve a site, unless something serves it already */
async function serve(site: (typeof sites)[number]): Promise<void> {
	if (await answers(site.url)) {
		if (await outdated(site.url)) {
			throw new Outdated(
				`${site.url} is served by something that was started before the site was last built:\n` +
					'its pages ask for scripts that it does not have. Stop it and run this again, or name\n' +
					'another port with PW_PORT or PW_LAB_PORT, and the tests build and serve the site themselves.'
			);
		}
		return;
	}

	console.log(`starting ${site.url}`);
	const server = spawn(site.command, {
		cwd: root,
		shell: true,
		detached: true,
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, ...site.env }
	});
	// known for stopping before it is waited for: the wait can end in more than one way
	servers.push(server);

	for (const end = Date.now() + 120_000; Date.now() < end;) {
		if (await answers(site.url)) return;
		if (server.exitCode !== null) break;
		carryOn();
		await new Promise((done) => setTimeout(done, 250));
	}
	throw new Error(`${site.url} did not come up`);
}

/** A spec file and all it imports as one script, with the stand-in for Playwright */
async function bundle(name: string, spec: string): Promise<string> {
	// the tests declare themselves when they are loaded, `run` is what then runs them
	const entry = join(out, `${name}.entry.js`);
	writeFileSync(
		entry,
		`import ${JSON.stringify(resolve(root, spec))};\nexport { run } from ${JSON.stringify(shim)};\n`
	);

	const built = await build({
		root,
		configFile: false,
		logLevel: 'silent',
		publicDir: false,
		resolve: { alias: { '@playwright/test': shim } },
		build: {
			write: false,
			minify: false,
			target: 'esnext',
			lib: { entry, formats: ['iife'], name: 'spec' },
			// the package says that only its styles have side effects, declaring tests is one
			rolldownOptions: { treeshake: false }
		}
	});

	const [{ output }] = Array.isArray(built) ? built : [built as { output: { code?: string }[] }];
	return output[0].code ?? '';
}

/** What became of a script */
interface Ran {
	/** it got to its end by itself, and this is what it answered */
	ended: boolean;
	value: unknown;
	/** the lines it logged, which Ardia also has when it stopped the script for taking too long */
	logs: string[];
	/** why it did not get to its end */
	error: string;
}

let scripts = 0;

/** Run a bundle as a script */
async function run(name: string, code: string, options: Options): Promise<Ran> {
	const file = join(out, `${name}.js`);
	writeFileSync(file, `${code}\nreturn await spec.run(${JSON.stringify(options)});\n`);

	const minutes = `${SCRIPT_TIME / 60_000}m`;
	const { status, success, data, error } = await ardia(
		['script', file, '--timeout', minutes],
		SCRIPT_TIME + 60_000,
		true
	);
	carryOn();
	// Ardia is gone, or whoever sits in front of it took the tabs away from the run
	if (status === 2) throw new Unreachable(error);

	const { value, logs } = (data ?? {}) as { value?: unknown; logs?: unknown };
	return {
		ended: status === 0 && success,
		value,
		logs: Array.isArray(logs) ? logs.map(String) : [],
		error
	};
}

/** the tab that `connect` opened, for the tests to run in */
let spare: string | undefined;

/**
 * Run the tests of a spec file, in as many scripts as it takes. A script can stop before all of
 * its tests had their turn: by itself, when its ten minutes are nearly over or a test left
 * something behind that it can not wait for, or because Ardia stopped it. What is known of a
 * script that was stopped is what it logged, when there is a log: the tests it finished, and
 * the one it was in. That one is blamed, and not run again.
 */
async function runAll(
	name: string,
	code: string,
	base: string,
	wanted: number[],
	titles: string[]
): Promise<Result[]> {
	const done: Result[] = [];
	let left = wanted;
	/**
	 * After a script that was stopped without a word of where it was: one test to a script, until
	 * one is stopped again. That can then only be the doing of its one test, and no test that
	 * passed is taken for the one that did not come back.
	 */
	let alone = false;

	while (left.length) {
		const only: number[] = alone ? left.slice(0, 1) : left;
		const mark = `${session}:${++scripts} `;
		const ran = await run(name, code, {
			baseURL: base,
			only,
			mark,
			until: Date.now() + SCRIPT_TIME - SCRIPT_MARGIN,
			control: controlURL,
			spare
		});

		const before = done.length;
		let reached: number | undefined;
		let asked = true;
		for (const line of ran.logs) {
			if (!line.startsWith(mark)) {
				// what a test logged itself
				console.log(line);
				continue;
			}
			const told = JSON.parse(line.slice(mark.length)) as Told;
			if ('start' in told) {
				reached = told.start;
			} else if ('result' in told) {
				reached = undefined;
				if (only.includes(told.result.index)) done.push(told.result);
			} else if (!interrupted) {
				// the tests do not depend on it: they are run again, without asking
				console.log(
					`The scripts can not ask whether the run goes on (${told.lost}).\n` +
						'A run that is interrupted will have to cut its script short.'
				);
				controlURL = undefined;
				asked = false;
			}
		}

		if (!ran.ended) {
			console.log(ran.error);
			// nothing of a script that was stopped is of use to the next one: not its tab, which
			// may be in the middle of something, and not what it kept, which may be out of date
			await shut();
			spare = await connect();

			const blamed: number | undefined = reached ?? (alone ? only[0] : undefined);
			if (blamed !== undefined) {
				done.push({
					index: blamed,
					title: titles[blamed],
					ok: false,
					error: `The script was stopped in the middle of this test.\n${ran.error}`,
					ms: 0
				});
			}
			alone = blamed === undefined && done.length === before;
		} else if (done.length === before && asked) {
			// can not be, and would go on for ever
			done.push({
				index: only[0],
				title: titles[only[0]],
				ok: false,
				error: 'The script came to its end without a word about this test.',
				ms: 0
			});
		}

		left = left.filter((index) => !done.some((result) => result.index === index));
	}

	return done;
}

let broken = 0;
let failed = 0;
let skipped = 0;
let passed = 0;
const started = Date.now();

/** A spec file that can not be run counts against the run, which goes on with the others */
function unusable(spec: string, why: string, kept?: string): void {
	broken += 1;
	console.log(`  ✘  ${spec} could not be loaded`);
	console.log(`\n${why.trim().replace(/^/gm, '       ')}\n`);
	if (kept) console.log(`       The script is kept in ${relative(root, kept)}\n`);
}

mkdirSync(out, { recursive: true });
/** the scripts that are kept for a look, since something that went wrong names a line of them */
const kept: string[] = [];
let unreachable = false;
let refused = false;

try {
	spare = await connect();

	for (const site of sites) await serve(site);

	for (const spec of specs) {
		carryOn();
		const name = spec.replace(/\W+/g, '-');
		// what is in a folder called lab is about the page of tests/lab
		const base = /(^|\/)lab\//.test(spec) ? labURL : baseURL;

		let code: string;
		try {
			code = await bundle(name, spec);
		} catch (error) {
			unusable(spec, error instanceof Error ? error.message : String(error));
			continue;
		}

		// no answer is not the same as no tests: a file that does not get as far as naming them
		// is one whose tests were not run
		const listed = await run(name, code, { baseURL: base, list: true });
		if (!listed.ended || !Array.isArray(listed.value)) {
			kept.push(join(out, `${name}.js`));
			unusable(
				spec,
				listed.error || 'The script did not answer the names of the tests.',
				kept.at(-1)
			);
			continue;
		}

		const titles = listed.value.map(String);
		const wanted = titles
			.map((_, index) => index)
			.filter((index) => grep === undefined || titles[index].includes(grep));
		if (!wanted.length) continue;

		for (const result of await runAll(name, code, base, wanted, titles)) {
			const title = `${spec} › ${titles[result.index] ?? result.title}`;
			const took = `(${(result.ms / 1000).toFixed(1)}s)`;
			if (result.skipped) {
				skipped += 1;
				console.log(`  -  ${title}`);
			} else if (result.ok) {
				passed += 1;
				console.log(`  ✓  ${title} ${took}`);
			} else {
				failed += 1;
				console.log(`  ✘  ${title} ${took}`);
				console.log(`\n${(result.error ?? '').replace(/^/gm, '       ')}\n`);
			}
		}
	}
} catch (error) {
	if (error instanceof Unreachable) {
		console.error(`Ardia can not be reached:\n${error.message}`);
		unreachable = true;
	} else if (error instanceof Outdated) {
		console.error(error.message);
		refused = true;
	} else if (!(error instanceof Interrupted)) {
		throw error;
	}
} finally {
	const closed = await shut();
	for (const server of servers) {
		try {
			if (server.pid) process.kill(-server.pid);
		} catch {
			// gone already
		}
	}
	control.close();

	if (!kept.length) rmSync(out, { recursive: true, force: true });
	if (interrupted) {
		console.log(`\n  interrupted${closed.status === 0 ? ', the tabs of the run are closed' : ''}`);
		if (closed.status !== 0) {
			console.log(
				`  its tabs may still be open: AGENT_BROWSER_SESSION=${session} ardia browse close`
			);
		}
	}
}

if (unreachable) process.exit(2);
if (refused) process.exit(1);
if (!interrupted && !broken && !failed && !skipped && !passed) mistaken('No tests found');

const counted = [
	...(broken ? [`${broken} ${broken === 1 ? 'file' : 'files'} could not be loaded`] : []),
	...(failed ? [`${failed} failed`] : []),
	...(skipped ? [`${skipped} skipped`] : []),
	`${passed} passed`
];
console.log(`\n  ${counted.join(', ')} (${((Date.now() - started) / 1000).toFixed(1)}s)`);

if (interrupted) process.exit(128 + constants.signals[interrupted]);
process.exit(broken || failed ? 1 : 0);
