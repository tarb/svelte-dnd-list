/**
 * Stands in for `@playwright/test` where the tests are run in Ardia: the part of Playwright
 * that the tests of this project use, on top of what a script of `ardia browse script` has to
 * work with. The tests are bundled with this file in the place of Playwright, see run.ts.
 *
 * What is not here is refused, with a message that says so: a test that was written for
 * Playwright is not to mean something else here without a word.
 */
import {
	inPage,
	listen,
	pack,
	unpack,
	type Answer,
	type Ask,
	type Complaint,
	type Step,
	type Wanted
} from './in-page.ts';

/** What a script of `ardia browse script` finds in its world, next to the timers of JavaScript */
interface Ardia {
	page: {
		goto(url: string): Promise<unknown>;
		evaluate<T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]): Promise<T>;
	};
	/** runs any command of `ardia browse` */
	browse(...args: string[]): Promise<{ text?: string; data?: unknown } | undefined>;
	sleep(ms: number): Promise<void>;
	/** adds a line to what the script answers, which is there also when its time ran out */
	log(text: string): void;
	/** kept from one script of a session to the next, as it was when Ardia last saved it */
	state: {
		/** the tab the tests run in, see `prepare`, and the size its window was given */
		tab?: string;
		size?: string;
		/** it tells its pages of touches */
		touch?: boolean;
		/** the mouse button that is held down */
		down?: string;
	};
}

export interface Options {
	baseURL: string;
	/** answer the names of the tests instead of running them */
	list?: boolean;
	/** the numbers of the tests to run, all of them when left out */
	only?: number[];
	/** what the lines begin with that tell the runner of the tests, see `Told` */
	mark?: string;
	/** when the script has to be over, as Date.now() has it: Ardia gives a script ten minutes */
	until?: number;
	/** where the runner says whether the run goes on, see `watch` */
	control?: string;
	/** a tab that the runner has opened and has no use for: the tests run in it */
	spare?: string;
}

export interface Result {
	index: number;
	title: string;
	ok: boolean;
	/** not run, because the test or its group says so */
	skipped?: boolean;
	error?: string;
	ms: number;
}

/**
 * What a script tells the runner as it goes, each in a line of its log: that a test begins, and
 * what it came to. What a script answers is lost when it is stopped, and what it keeps in
 * `state` is as old as the last time Ardia saved it. Its log is neither. `lost` is for a script
 * that ended because it could not ask the runner whether the run goes on, see `watch`.
 */
export type Told = { start: number } | { result: Result } | { lost: string };

const ardia = globalThis as unknown as Ardia;

const LIBRARY = `(${inPage.toString()})(${pack.toString()}, ${unpack.toString()})`;
const LISTEN = `(${listen.toString()})()`;
const VIEWPORT = { width: 1280, height: 720 };
const TEST_TIMEOUT = 30_000;
const EXPECT_TIMEOUT = 5_000;
const POLL = 25;
/** how long past its time a test gets to end by itself, before it is left to itself */
const GIVE = 1_000;
/** how long the commands of a test that is over are waited for */
const SETTLE = 3_000;
/** how long the page of a test gets to make way for the next one */
const EMPTY = 5_000;
/** how often the runner is asked whether the run goes on */
const WATCH = 300;
/** what a script has to have left of its ten minutes for one more test, next to the time of it */
const MARGIN = 20_000;
const HERE =
	'the stand-in for Playwright that the tests run with in Ardia (tests/ardia/playwright.ts)';

let config: Options = { baseURL: 'http://localhost/' };

const normal = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** A text or a pattern to look for, in a shape that can be sent to the page */
const wanted = (value: string | RegExp): Wanted =>
	value instanceof RegExp ? { source: value.source, flags: value.flags } : value;

/** Something to expect that is not a value but a way to tell whether a value will do */
interface Asymmetric {
	asymmetricMatch(other: unknown): boolean;
	toString(): string;
}

const isAsymmetric = (value: unknown): value is Asymmetric =>
	typeof (value as Asymmetric | null)?.asymmetricMatch === 'function';

/** A value the way it is shown where an expectation was not met */
function format(value: unknown, indent = '', above: unknown[] = []): string {
	if (typeof value === 'string') return JSON.stringify(value);
	if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
	if (typeof value === 'bigint') return `${value}n`;
	if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
	if (typeof value !== 'object' || value === null) return String(value);
	if (value instanceof RegExp || isAsymmetric(value)) return value.toString();
	if (value instanceof Date)
		return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
	if (value instanceof Error) return `[${value.name}: ${value.message}]`;
	if (value instanceof Locator) return `Locator(${value.toString()})`;
	if (above.includes(value)) return '[Circular]';

	const inner = `${indent} `;
	const show = (item: unknown) => format(item, inner, [...above, value]);
	const lines = (open: string, items: string[], close: string) =>
		items.length
			? `${open}\n${items.map((item) => `${inner}${item}`).join(',\n')}\n${indent}${close}`
			: `${open}${close}`;

	if (Array.isArray(value)) return lines('[', Array.from(value, show), ']');
	if (value instanceof Set) return lines('Set {', Array.from(value, show), '}');
	if (value instanceof Map) {
		return lines(
			'Map {',
			Array.from(value, ([key, item]) => `${show(key)} => ${show(item)}`),
			'}'
		);
	}
	return lines(
		'{',
		Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${show(item)}`),
		'}'
	);
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Say no to what is not here, where passing over it would change what a test means */
function refuse(what: string): never {
	throw new Error(`${what} is not part of ${HERE}`);
}

/** Say no to the options that are not known here: `names` are the ones that are */
function known(where: string, options: object | undefined, names: string[]): void {
	for (const key of Object.keys(options ?? {})) {
		if (!names.includes(key)) refuse(`The option "${key}" of ${where}`);
	}
}

/** `made`, where asking for a member that it does not have is refused and not just undefined */
function strict<Made extends object>(name: string, made: Made): Made {
	return new Proxy(made, {
		get(target, key, receiver) {
			// `then` is asked of everything that is handed to a promise
			if (typeof key === 'symbol' || key in target || key === 'then') {
				return Reflect.get(target, key, receiver) as unknown;
			}
			return refuse(`${name}.${key}`);
		}
	});
}

/* ---------------------------------------------------------------------------------------------
 * the test that is running
 * ------------------------------------------------------------------------------------------ */

/**
 * The test that is running, and when it has taken too long. Its number tells it from every
 * other test: 0 is for no test at all.
 */
let current = { number: 0, started: 0, timeout: TEST_TIMEOUT, deadline: Infinity };
let count = 0;
/** set when the run is over before its time, see `watch`, and why when that was for no answer */
let halted = false;
let lost: string | undefined;

const late = () => `Test timeout of ${current.timeout}ms exceeded.`;

/**
 * Before anything is done for a test: only the test that is running may do it, and only for as
 * long as it has. A test that was given up on, for waiting on something that never came, could
 * otherwise wake up later and act in the tab of the test that is running by then.
 */
function guard(test: number): void {
	if (halted) throw new Error('The run was stopped.');
	if (test !== current.number) throw new Error('This test is over, and can do nothing any more.');
	if (Date.now() > current.deadline) throw new Error(late());
}

/** The commands that are under way, for a test that is over before they are */
const under = new Set<Promise<unknown>>();

function tracked<Value>(command: Promise<Value>): Promise<Value> {
	const done = () => under.delete(command);
	under.add(command);
	command.then(done, done);
	return command;
}

/** Wait for the commands of a test that is over to come back. False when they do not. */
async function settled(): Promise<boolean> {
	for (const end = Date.now() + SETTLE; under.size;) {
		if (Date.now() > end) return false;
		await new Promise((done) => setTimeout(done, POLL));
	}
	return true;
}

/** What `ardia browse` says when it does not do as it was asked, with its word for the reason */
interface Refused extends Error {
	code?: string;
}

/** Run one of the commands of `ardia browse`, for a test */
async function browse(test: number, ...args: (string | number)[]): Promise<unknown> {
	guard(test);
	try {
		return (await tracked(ardia.browse(...args.map(String))))?.data;
	} catch (error) {
		const failed: Refused = new Error(
			`${messageOf(error)}\nCommand: ardia browse ${args.join(' ')}`,
			{ cause: error }
		);
		failed.code = (error as Refused).code;
		throw failed;
	}
}

/** Open a tab for the tests, in the background. The commands that follow are for it. */
async function openTab(test: number): Promise<string> {
	return ((await browse(test, 'tab', 'new', 'about:blank')) as { tabId: string }).tabId;
}

/** Give the window of the tab a size. A tab that was only just opened is not ready for that yet. */
async function resize(test: number, width: number, height: number): Promise<void> {
	const size = `${width}x${height}`;
	if (ardia.state.size === size) return;

	for (;;) {
		try {
			await browse(test, 'set', 'viewport', width, height, 1);
			ardia.state.size = size;
			return;
		} catch (error) {
			if ((error as Refused).code !== 'viewport_needs_hidden_tab') throw error;
			await ardia.sleep(POLL);
		}
	}
}

/** Ask the page something, see in-page.ts */
async function ask(page: Page, name: string, ...args: unknown[]): Promise<Answer> {
	guard(page.test);
	const packed = pack(args);
	// the page does not keep a test waiting for longer than the test has, which may be for ever:
	// as long as a timer can be set for, then
	const time = Math.min(2 ** 31 - 1, Math.max(0, current.deadline - Date.now()));

	const answered =
		(await tracked(
			ardia.page.evaluate(
				(name: string, args: string, time: number) =>
					window.__ardiaPage?.(name, args, time) ?? null,
				name,
				packed,
				time
			)
		)) ??
		// A page that is asked for the first time is first given what answers. That is a long
		// text, which takes its time to get there: too long to send it with every question.
		(await tracked(
			ardia.page.evaluate(
				(library: string, listener: string, name: string, args: string, time: number) => {
					if (!window.__ardiaEvents) (0, eval)(listener);
					window.__ardiaPage ??= (0, eval)(library) as Ask;
					return window.__ardiaPage(name, args, time);
				},
				LIBRARY,
				LISTEN,
				name,
				packed,
				time
			)
		));
	const answer = unpack(answered) as Answer;

	page.deliver(answer.events);
	if (answer.late) throw new Error(late());
	if (answer.error !== undefined) throw new Error(answer.error);
	return answer;
}

interface Timed {
	timeout?: number;
}

/**
 * Ask the page about the one element of a locator, once that element is there and, where the
 * page waits for more than that, as it has to be. `timeout` is how long that may take: as
 * long as the test has, when it is left out.
 */
async function found(
	locator: Locator,
	name: string,
	args: unknown[] = [],
	timeout?: number
): Promise<unknown> {
	const end = timeout ? Date.now() + timeout : Infinity;
	let waited = '';

	for (;;) {
		let answer: Answer;
		try {
			answer = await ask(locator.page, name, locator.steps, ...args);
		} catch (error) {
			throw new Error(`${messageOf(error)}${waited}\nLocator: ${locator.toString()}`, {
				cause: error
			});
		}
		if (!answer.missing) return answer.value;

		waited = answer.why ? `\nWaited for the element ${answer.why}` : '';
		if (Date.now() >= end) {
			throw new Error(`Timeout ${timeout}ms exceeded.${waited}\nLocator: ${locator.toString()}`);
		}
		await ardia.sleep(POLL);
	}
}

/* ---------------------------------------------------------------------------------------------
 * pages and locators
 * ------------------------------------------------------------------------------------------ */

interface Named {
	name?: string | RegExp;
	exact?: boolean;
	level?: number;
}

interface Exact {
	exact?: boolean;
}

interface Kept {
	hasText?: string | RegExp;
	hasNotText?: string | RegExp;
	has?: Locator;
	hasNot?: Locator;
}

interface Size {
	width: number;
	height: number;
}

interface Box extends Size {
	x: number;
	y: number;
}

interface ElementState {
	focused: boolean;
	disabled: boolean;
	enabled: boolean;
	visible: boolean;
	checked: boolean;
}

type Button = 'left' | 'right' | 'middle';

interface Pressed {
	button?: Button;
}

interface Clicked extends Pressed, Timed {
	/** press whatever is there, without waiting for the element to be the one that gets it */
	force?: boolean;
}

type InPage = (...args: never[]) => unknown;

/** The ways to look for elements, which a page and a locator share */
const steps = {
	css(selector: string): Step {
		if (typeof selector !== 'string' || / >> |^(text|xpath|role)=/.test(selector)) {
			throw new Error(`only CSS selectors are understood here, not ${format(selector)}`);
		}
		return { type: 'css', value: selector };
	},
	role(role: string, options: Named = {}): Step {
		// the roles themselves are told by the page, which refuses the ones it does not know
		known('getByRole', options, ['name', 'exact', 'level']);
		const { name, exact = false, level } = options;
		return {
			type: 'role',
			role,
			name: name === undefined ? undefined : wanted(name),
			exact,
			level
		};
	},
	by(type: 'label' | 'alt' | 'text', text: string | RegExp, options: Exact = {}): Step {
		known(`getBy${{ label: 'Label', alt: 'AltText', text: 'Text' }[type]}`, options, ['exact']);
		return { type, value: wanted(text), exact: options.exact ?? false };
	},
	/** Which of the elements to keep */
	kept(where: string, options: Kept = {}): Step[] {
		known(where, options, ['hasText', 'hasNotText', 'has', 'hasNot']);
		const { hasText, hasNotText, has, hasNot } = options;
		const added: Step[] = [];
		if (hasText !== undefined) added.push({ type: 'hasText', value: wanted(hasText) });
		if (hasNotText !== undefined) added.push({ type: 'hasNotText', value: wanted(hasNotText) });
		if (has !== undefined) added.push({ type: 'has', value: has.steps });
		if (hasNot !== undefined) added.push({ type: 'hasNot', value: hasNot.steps });
		return added;
	}
};

const shown = (value: Wanted) =>
	typeof value === 'string' ? JSON.stringify(value) : `/${value.source}/${value.flags}`;

/** The steps of a locator the way they are named where something went wrong with it */
function spell(all: Step[]): string {
	return all
		.map((step) => {
			switch (step.type) {
				case 'css':
					return step.value;
				case 'nth':
					return `nth(${step.value})`;
				case 'has':
				case 'hasNot':
					return `${step.type}(${spell(step.value)})`;
				case 'role':
					return `role(${[
						step.role,
						...(step.name === undefined ? [] : [`name: ${shown(step.name)}`]),
						...(step.level === undefined ? [] : [`level: ${step.level}`])
					].join(', ')})`;
				default:
					return `${step.type}(${shown(step.value)})`;
			}
		})
		.join(' >> ');
}

class Locator {
	readonly page: Page;
	readonly steps: Step[];

	constructor(page: Page, steps: Step[]) {
		this.page = page;
		this.steps = steps;
	}

	private with(...added: Step[]): Locator {
		return new Locator(this.page, [...this.steps, ...added]);
	}

	/** Ask the page about the one element, for a call that only takes how long that may take */
	private one(call: string, name: string, args: unknown[], options?: Timed): Promise<unknown> {
		known(`locator.${call}`, options, ['timeout']);
		return found(this, name, args, options?.timeout);
	}

	toString(): string {
		return spell(this.steps);
	}

	locator(selector: string, options?: Kept): Locator {
		return this.with(steps.css(selector), ...steps.kept('locator.locator', options));
	}

	getByRole(role: string, options?: Named): Locator {
		return this.with(steps.role(role, options));
	}

	getByLabel(text: string | RegExp, options?: Exact): Locator {
		return this.with(steps.by('label', text, options));
	}

	getByAltText(text: string | RegExp, options?: Exact): Locator {
		return this.with(steps.by('alt', text, options));
	}

	getByText(text: string | RegExp, options?: Exact): Locator {
		return this.with(steps.by('text', text, options));
	}

	nth(index: number): Locator {
		return this.with({ type: 'nth', value: index });
	}

	first(): Locator {
		return this.nth(0);
	}

	last(): Locator {
		return this.nth(-1);
	}

	filter(options?: Kept): Locator {
		return this.with(...steps.kept('locator.filter', options));
	}

	async count(): Promise<number> {
		return (await ask(this.page, 'count', this.steps)).value as number;
	}

	async allTextContents(): Promise<string[]> {
		return (await ask(this.page, 'texts', this.steps)).value as string[];
	}

	async allInnerTexts(): Promise<string[]> {
		return (await ask(this.page, 'innerTexts', this.steps)).value as string[];
	}

	boundingBox(options?: Timed): Promise<Box | null> {
		return this.one('boundingBox', 'box', [], options) as Promise<Box | null>;
	}

	innerText(options?: Timed): Promise<string> {
		return this.one('innerText', 'innerText', [], options) as Promise<string>;
	}

	evaluate(fn: InPage, arg?: unknown, options?: Timed): Promise<unknown> {
		return this.one('evaluate', 'evaluate', [fn.toString(), arg], options);
	}

	async evaluateAll(fn: InPage, arg?: unknown): Promise<unknown> {
		return (await ask(this.page, 'evaluateAll', this.steps, fn.toString(), arg)).value;
	}

	async focus(options?: Timed): Promise<void> {
		await this.one('focus', 'focus', [], options);
	}

	async scrollIntoViewIfNeeded(options?: Timed): Promise<void> {
		await this.one('scrollIntoViewIfNeeded', 'reveal', [], options);
	}

	/**
	 * Press the element with the mouse, once it is there to be pressed: in view, not disabled,
	 * and not behind something else. See `point` in in-page.ts.
	 */
	async click(options: Clicked = {}): Promise<void> {
		known('locator.click', options, ['button', 'force', 'timeout']);
		const { button, force = false, timeout } = options;
		const { x, y } = (await found(this, 'point', [force], timeout)) as { x: number; y: number };

		await this.page.mouse.move(x, y);
		await this.page.mouse.down({ button });
		await this.page.mouse.up({ button });
	}

	private async checked(): Promise<boolean> {
		return ((await found(this, 'state')) as ElementState).checked;
	}

	private async tick(to: boolean, options: Clicked = {}): Promise<void> {
		known(to ? 'locator.check' : 'locator.uncheck', options, ['force', 'timeout']);
		if ((await this.checked()) === to) return;

		await this.click(options);
		if ((await this.checked()) !== to) {
			throw new Error(
				`Clicking the checkbox did not change its state\nLocator: ${this.toString()}`
			);
		}
	}

	check(options?: Clicked): Promise<void> {
		return this.tick(true, options);
	}

	uncheck(options?: Clicked): Promise<void> {
		return this.tick(false, options);
	}

	/** Wait for the element to be there to be seen, or to be in another `state` */
	async waitFor(
		options: Timed & { state?: 'attached' | 'detached' | 'visible' | 'hidden' } = {}
	): Promise<void> {
		known('locator.waitFor', options, ['state', 'timeout']);
		const { state = 'visible', timeout } = options;
		const end = timeout ? Date.now() + timeout : Infinity;

		for (;;) {
			let answer: Answer;
			try {
				answer = await ask(this.page, 'state', this.steps);
			} catch (error) {
				throw new Error(`${messageOf(error)}\nLocator: ${this.toString()}`, { cause: error });
			}
			const visible = !answer.missing && (answer.value as ElementState).visible;
			const reached = {
				attached: !answer.missing,
				detached: !!answer.missing,
				visible,
				hidden: !visible
			}[state];
			if (reached) return;

			if (Date.now() >= end) {
				throw new Error(
					`Timeout ${timeout}ms exceeded.\nWaited for the element to be ${state}\n` +
						`Locator: ${this.toString()}`
				);
			}
			await ardia.sleep(POLL);
		}
	}
}

interface Heard {
	pageerror: (error: Error) => void;
	console: (message: { type(): string; text(): string }) => void;
}

class Page {
	/** the number of the test this is the page of */
	readonly test: number;
	private readonly handlers: { [Kind in keyof Heard]: Heard[Kind][] } = {
		pageerror: [],
		console: []
	};
	private viewport: Size;
	private pointer = { x: 0, y: 0 };

	constructor(test: number, viewport: Size) {
		this.test = test;
		this.viewport = { ...viewport };
	}

	readonly mouse = {
		move: async (x: number, y: number, options: { steps?: number } = {}): Promise<void> => {
			known('mouse.move', options, ['steps']);
			const { steps: count = 1 } = options;
			const from = this.pointer;
			for (let step = 1; step <= count; ++step) {
				await browse(
					this.test,
					'mouse',
					'move',
					from.x + ((x - from.x) * step) / count,
					from.y + ((y - from.y) * step) / count
				);
			}
			this.pointer = { x, y };
		},
		down: async (options: Pressed = {}): Promise<void> => {
			known('mouse.down', options, ['button']);
			const { button = 'left' } = options;
			ardia.state.down = button;
			await browse(this.test, 'mouse', 'down', button);
		},
		up: async (options: Pressed = {}): Promise<void> => {
			known('mouse.up', options, ['button']);
			await browse(this.test, 'mouse', 'up', options.button ?? 'left');
			ardia.state.down = undefined;
		},
		wheel: async (deltaX: number, deltaY: number): Promise<void> => {
			for (let attempt = 1; ; ++attempt) {
				// the page is told what is asked here, for the event to say so too: see `listen`
				await ask(this, 'wheel', deltaX, deltaY);
				try {
					await browse(this.test, 'mouse', 'wheel', deltaY, deltaX);
					return;
				} catch (error) {
					// On a machine that is busy, a turn of the wheel can get lost on its way to the
					// page. It is made again when the page says that it never came, and only then.
					const lost = (error as Refused).code === 'input_not_delivered' && attempt < 3;
					if (!lost || !(await ask(this, 'unturned')).value) throw error;
				}
			}
		}
	};

	readonly keyboard = {
		press: async (key: string, options?: object): Promise<void> => {
			known('keyboard.press', options, []);
			await browse(this.test, 'press', key, '--no-humanize');
		}
	};

	locator(selector: string, options?: Kept): Locator {
		return new Locator(this, [steps.css(selector), ...steps.kept('page.locator', options)]);
	}

	getByRole(role: string, options?: Named): Locator {
		return new Locator(this, [steps.role(role, options)]);
	}

	getByLabel(text: string | RegExp, options?: Exact): Locator {
		return new Locator(this, [steps.by('label', text, options)]);
	}

	getByAltText(text: string | RegExp, options?: Exact): Locator {
		return new Locator(this, [steps.by('alt', text, options)]);
	}

	getByText(text: string | RegExp, options?: Exact): Locator {
		return new Locator(this, [steps.by('text', text, options)]);
	}

	on<Kind extends keyof Heard>(event: Kind, handler: Heard[Kind]): void {
		if (!(event in this.handlers)) throw new Error(`page.on('${event}') is not there in Ardia`);
		this.handlers[event].push(handler);
	}

	/** Pass on what the page said to those who asked to hear it */
	deliver(events: Complaint[]): void {
		for (const event of events) {
			if (event.kind === 'pageerror') {
				const error = new Error(event.message);
				for (const handler of this.handlers.pageerror) handler(error);
			} else {
				const message = { type: () => event.type, text: () => event.text };
				for (const handler of this.handlers.console) handler(message);
			}
		}
	}

	async goto(url: string, options?: object): Promise<void> {
		known('page.goto', options, []);
		guard(this.test);
		await tracked(ardia.page.goto(new URL(url, config.baseURL).href));
	}

	async evaluate(fn: string | InPage, arg?: unknown): Promise<unknown> {
		const answer =
			typeof fn === 'string'
				? await ask(this, 'expression', fn)
				: await ask(this, 'run', fn.toString(), arg);
		return answer.value;
	}

	async waitForTimeout(ms: number): Promise<void> {
		guard(this.test);
		// not for longer than the test has, which is over then
		await ardia.sleep(Math.max(0, Math.min(ms, current.deadline - Date.now() + 1)));
		guard(this.test);
	}

	async addStyleTag(options: { content: string }): Promise<void> {
		known('page.addStyleTag', options, ['content']);
		await ask(this, 'style', options.content);
	}

	viewportSize(): Size {
		return { ...this.viewport };
	}

	async setViewportSize(size: Size): Promise<void> {
		// whole pixels, where a size that was worked out from the page may not be
		const width = Math.round(size.width);
		const height = Math.round(size.height);
		this.viewport = { width, height };
		await resize(this.test, width, height);
	}

	/** As far as the tests go, a context is where a DevTools session comes from */
	context() {
		return {
			newCDPSession: () =>
				Promise.resolve({
					send: async (method: string, params: object = {}): Promise<unknown> => {
						const answer = await browse(
							this.test,
							'cdp',
							method,
							'--params',
							JSON.stringify(params)
						);
						return (answer as { result?: unknown } | undefined)?.result;
					}
				})
		};
	}
}

/** Fetches a page the way the `request` of Playwright does, from the site itself */
const requests = (page: Page) => ({
	async get(url: string, options?: object): Promise<{ text(): Promise<string> }> {
		known('request.get', options, []);
		const target = new URL(url, config.baseURL).href;
		await page.goto(config.baseURL);
		const body = (await ask(page, 'fetch', target)).value as string;
		return { text: () => Promise.resolve(body) };
	}
});

/* ---------------------------------------------------------------------------------------------
 * expect
 * ------------------------------------------------------------------------------------------ */

type Bag = Record<string, unknown>;

/**
 * Whether two values are equal the way `toEqual` of Playwright has it: by what they hold, be
 * they dates, patterns, errors, maps or sets, and with a property that is undefined as good
 * as one that is not there. With `partly` it is `toMatchObject`: an object may have more than
 * is expected of it, and has to have every property that is.
 */
function equals(a: unknown, b: unknown, partly = false): boolean {
	if (isAsymmetric(b)) return b.asymmetricMatch(a);
	if (isAsymmetric(a)) return a.asymmetricMatch(b);
	if (a instanceof Error && b instanceof Error) return a.message === b.message;
	if (Object.is(a, b)) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;

	// a date is not equal to an object without properties: they have to be the same kind of thing
	const kind = Object.prototype.toString.call(a);
	if (kind !== Object.prototype.toString.call(b)) return false;

	if (a instanceof Date) return a.getTime() === (b as Date).getTime();
	if (a instanceof RegExp)
		return a.source === (b as RegExp).source && a.flags === (b as RegExp).flags;
	if (['[object Number]', '[object String]', '[object Boolean]'].includes(kind)) {
		return Object.is(a.valueOf(), b.valueOf());
	}
	if (a instanceof Set && b instanceof Set) {
		return (
			a.size === b.size &&
			[...a].every((item) => b.has(item) || [...b].some((other) => equals(item, other)))
		);
	}
	if (a instanceof Map && b instanceof Map) {
		return (
			a.size === b.size &&
			[...a].every(([key, item]) =>
				b.has(key)
					? equals(item, b.get(key))
					: [...b].some(([other, value]) => equals(key, other) && equals(item, value))
			)
		);
	}
	if (Array.isArray(a) && Array.isArray(b)) {
		// by index, for the places of a list that nothing was ever put in to count as well
		return a.length === b.length && [...a.keys()].every((i) => equals(a[i], b[i], partly));
	}

	if (partly) {
		return Object.keys(b).every(
			(key) => key in a && equals((a as Bag)[key], (b as Bag)[key], true)
		);
	}
	return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
		equals((a as Bag)[key], (b as Bag)[key])
	);
}

/** For what is asked of numbers: anything else is a mistake in the test, and not just not so */
function numbers(actual: unknown, expected: unknown, kinds = ['number', 'bigint']): number[] {
	const name = kinds.join(' or ');
	if (!kinds.includes(typeof expected)) {
		throw new Error(`expected value must be a ${name}\nExpected: ${format(expected)}`);
	}
	if (!kinds.includes(typeof actual)) {
		throw new Error(`received value must be a ${name}\nReceived: ${format(actual)}`);
	}
	return [actual as number, expected as number];
}

/**
 * What can be expected of a value. Each of them says whether it is so, or throws when it can
 * not be asked of that value, as Playwright does.
 */
const checks = {
	toBe: (actual: unknown, expected: unknown) => Object.is(actual, expected),
	toEqual: (actual: unknown, expected: unknown) => equals(actual, expected),
	toMatchObject(actual: unknown, expected: unknown) {
		for (const [name, value] of [
			['received', actual],
			['expected', expected]
		]) {
			if (typeof value !== 'object' || value === null) {
				throw new Error(`${name as string} value must be a non-null object\n${format(value)}`);
			}
		}
		return equals(actual, expected, true);
	},
	toBeCloseTo(actual: unknown, expected: unknown, digits = 2) {
		const [received, value] = numbers(actual, expected, ['number']);
		// two infinities are as close as it gets, where their difference is not a number
		return received === value || Math.abs(value - received) < 10 ** -digits / 2;
	},
	toBeGreaterThan(actual: unknown, expected: unknown) {
		const [received, value] = numbers(actual, expected);
		return received > value;
	},
	toBeGreaterThanOrEqual(actual: unknown, expected: unknown) {
		const [received, value] = numbers(actual, expected);
		return received >= value;
	},
	toBeLessThan(actual: unknown, expected: unknown) {
		const [received, value] = numbers(actual, expected);
		return received < value;
	},
	toBeLessThanOrEqual(actual: unknown, expected: unknown) {
		const [received, value] = numbers(actual, expected);
		return received <= value;
	},
	toHaveLength(actual: unknown, expected: unknown) {
		const length = (actual as { length?: unknown } | null | undefined)?.length;
		if (typeof length !== 'number') {
			throw new Error(
				`received value must have a length property whose value must be a number\n` +
					`Received: ${format(actual)}`
			);
		}
		if (!Number.isSafeInteger(expected) || (expected as number) < 0) {
			throw new Error(
				`expected value must be a non-negative integer\nExpected: ${format(expected)}`
			);
		}
		return length === expected;
	},
	toContain(actual: unknown, expected: unknown) {
		if (actual === null || actual === undefined) {
			throw new Error(`received value must not be null nor undefined\nReceived: ${format(actual)}`);
		}
		if (typeof actual === 'string') {
			if (typeof expected !== 'string') {
				throw new Error(
					`expected value must be a string if received value is a string\n` +
						`Expected: ${format(expected)}`
				);
			}
			return actual.includes(expected);
		}
		return [...(actual as Iterable<unknown>)].indexOf(expected) !== -1;
	},
	toMatch(actual: unknown, expected: unknown) {
		if (typeof actual !== 'string') {
			throw new Error(`received value must be a string\nReceived: ${format(actual)}`);
		}
		if (typeof expected === 'string') return actual.includes(expected);
		if (expected instanceof RegExp) return expected.test(actual);
		throw new Error(
			`expected value must be a string or regular expression\nExpected: ${format(expected)}`
		);
	},
	toBeDefined: (actual: unknown) => actual !== undefined,
	toBeUndefined: (actual: unknown) => actual === undefined,
	toBeNull: (actual: unknown) => actual === null,
	toBeTruthy: (actual: unknown) => !!actual,
	toBeFalsy: (actual: unknown) => !actual
};

type Check = (actual: unknown, expected?: unknown, digits?: number) => boolean;
type Matchers<Returned> = Record<
	keyof typeof checks,
	(expected?: unknown, digits?: number) => Returned
> & {
	readonly not: Matchers<Returned>;
};

/** A matcher for every check there is, each made by `make`, with their opposites under `not` */
function matchers<Returned>(
	negate: boolean,
	make: (
		name: string,
		check: Check,
		negate: boolean
	) => (expected?: unknown, digits?: number) => Returned
): Matchers<Returned> {
	const made = {
		get not() {
			return matchers(!negate, make);
		}
	} as Matchers<Returned>;

	for (const [name, check] of Object.entries(checks)) {
		made[name as keyof typeof checks] = make(name, check, negate);
	}
	return made;
}

/** What an expectation says when it is not met: `said` is what was wrong */
function failure(name: string, negate: boolean, said: string, message?: string): Error {
	const call = `expect(received).${negate ? 'not.' : ''}${name}(expected)`;
	return new Error(`${message ? `${message}\n` : ''}${call}\n${said}`);
}

const versus = (expected: string, received: string) =>
	`Expected: ${expected}\nReceived: ${received}`;

/** What is wrong with a value, if anything: it is not as expected, or it can not be asked that */
function wrong(
	name: string,
	check: Check,
	negate: boolean,
	actual: unknown,
	expected: unknown,
	digits: number | undefined,
	message?: string
): Error | undefined {
	try {
		if (check(actual, expected, digits) !== negate) return undefined;
	} catch (thrown) {
		return failure(name, negate, messageOf(thrown), message);
	}
	return failure(name, negate, versus(format(expected), format(actual)), message);
}

const valueMatchers = (actual: unknown, message?: string) =>
	matchers<void>(false, (name, check, negate) => (expected, digits) => {
		const error = wrong(name, check, negate, actual, expected, digits, message);
		if (error) throw error;
	});

interface Polled extends Timed {
	/** how long to wait before the value is asked for again, the last of them from then on */
	intervals?: number[];
	message?: string;
}

/** The same, of a value that is asked for again and again until it is as expected */
function pollMatchers(read: () => unknown, options: Polled = {}) {
	known('expect.poll', options, ['timeout', 'intervals', 'message']);
	const { timeout = EXPECT_TIMEOUT, intervals = [POLL * 2], message } = options;
	const test = current.number;

	return matchers<Promise<void>>(false, (name, check, negate) => async (expected, digits) => {
		const end = Date.now() + timeout;
		for (let round = 0; ; ++round) {
			guard(test);
			const actual = await read();
			// a value that can not be asked this may still become one that can
			const error = wrong(name, check, negate, actual, expected, digits, message);
			if (!error) return;
			if (Date.now() >= end) {
				error.message = `expect.poll\n${error.message}\nTimeout: ${timeout}ms`;
				throw error;
			}

			await ardia.sleep(intervals[Math.min(round, intervals.length - 1)]);
		}
	});
}

/** Whether a text is as expected. White space does not matter, but to a pattern: it gets it all. */
function textIs(text: string, expected: string | RegExp): boolean {
	if (typeof expected === 'string') return normal(text) === normal(expected);
	expected.lastIndex = 0;
	return expected.test(text);
}

/** What was seen of a locator: whether it is as expected, and what there was instead */
interface Seen {
	pass: boolean;
	received: unknown;
	/** the one element that this is about is not there */
	missing?: boolean;
}

/** What can be expected of a locator, given the time it takes to come true */
function locatorMatchers(locator: Locator, message?: string, negate = false) {
	const { page } = locator;

	const until = async (
		name: string,
		expected: string,
		look: () => Promise<Seen>,
		options: Timed = {}
	): Promise<void> => {
		known(`expect(locator).${name}`, options, ['timeout']);
		const { timeout = EXPECT_TIMEOUT } = options;
		const end = Date.now() + timeout;

		for (;;) {
			const { pass, received, missing = false } = await look();
			// What is said of the one element is not so while that element is not there, and the
			// opposite is not so either: `not` does not make an expectation of nothing come true.
			if (!missing && pass !== negate) return;
			if (Date.now() >= end) {
				const error = failure(
					name,
					negate,
					versus(expected, missing ? '<element(s) not found>' : format(received)),
					message
				);
				error.message += `\nLocator: ${locator.toString()}\nTimeout: ${timeout}ms`;
				throw error;
			}

			await ardia.sleep(POLL);
		}
	};
	const single = <Item>(items: Item[]): Item[] => {
		if (items.length > 1) {
			throw new Error(
				`strict mode violation: the locator resolved to ${items.length} elements\n` +
					`Locator: ${locator.toString()}`
			);
		}
		return items;
	};
	/** Something about the one element. What is not there is not visible, and nothing else. */
	const state = (name: string, key: keyof ElementState) => (options?: Timed) =>
		until(
			name,
			'true',
			async () => {
				const answer = await ask(page, 'state', locator.steps);
				if (answer.missing) return { pass: false, received: false, missing: key !== 'visible' };

				const value = (answer.value as ElementState)[key];
				return { pass: value, received: value };
			},
			options
		);

	return {
		get not() {
			return locatorMatchers(locator, message, !negate);
		},

		toHaveCount: (expected: number, options?: Timed) =>
			until(
				'toHaveCount',
				format(expected),
				async () => {
					const count = (await ask(page, 'count', locator.steps)).value;
					return { pass: count === expected, received: count };
				},
				options
			),

		/** A list of texts is about all the elements there are, one text about the one element */
		toHaveText: (expected: string | RegExp | (string | RegExp)[], options?: Timed) =>
			until(
				'toHaveText',
				format(expected),
				async () => {
					const texts = (await ask(page, 'texts', locator.steps)).value as string[];
					if (Array.isArray(expected)) {
						return {
							pass:
								texts.length === expected.length &&
								expected.every((text, i) => textIs(texts[i], text)),
							received: texts.map(normal)
						};
					}

					const [text] = single(texts);
					if (text === undefined) return { pass: false, received: undefined, missing: true };
					return { pass: textIs(text, expected), received: normal(text) };
				},
				options
			),

		/** The value can be left out, to expect the attribute to be there at all */
		toHaveAttribute(name: string, value?: string | RegExp | Timed, options?: Timed) {
			const text = typeof value === 'string' || value instanceof RegExp ? value : undefined;
			const is = (attribute: string) => {
				// a value is compared as it is, white space and all
				if (text instanceof RegExp) return textIs(attribute, text);
				return text === undefined || attribute === text;
			};

			return until(
				'toHaveAttribute',
				text === undefined ? name : `${name}=${format(text)}`,
				async () => {
					const answer = await ask(page, 'attributes', locator.steps, name);
					const [attribute] = single(answer.value as (string | null)[]);
					if (attribute === undefined) return { pass: false, received: undefined, missing: true };
					return { pass: attribute !== null && is(attribute), received: attribute };
				},
				text === undefined ? (value as Timed | undefined) : options
			);
		},

		toBeFocused: state('toBeFocused', 'focused'),
		toBeVisible: state('toBeVisible', 'visible'),
		toBeDisabled: state('toBeDisabled', 'disabled'),
		toBeEnabled: state('toBeEnabled', 'enabled')
	};
}

export const expect = strict(
	'expect',
	Object.assign(
		(actual: unknown, message?: string | { message?: string }) => {
			const said = typeof message === 'string' ? message : message?.message;
			return actual instanceof Locator
				? locatorMatchers(actual, said)
				: valueMatchers(actual, said);
		},
		{
			poll: pollMatchers,
			stringMatching: (pattern: string | RegExp): Asymmetric => ({
				asymmetricMatch: (other) => typeof other === 'string' && new RegExp(pattern).test(other),
				toString: () => `stringMatching(${pattern.toString()})`
			})
		}
	)
);

/* ---------------------------------------------------------------------------------------------
 * tests
 * ------------------------------------------------------------------------------------------ */

interface Fixtures {
	page: Page;
	request: ReturnType<typeof requests>;
}

type Body = (fixtures: Fixtures) => unknown;

interface Use {
	hasTouch?: boolean;
	viewport?: Size;
	/** what a browser is started with is of no use here: it is running already */
	launchOptions?: unknown;
}

interface Suite {
	title: string;
	parent: Suite | undefined;
	before: Body[];
	after: Body[];
	use: Use;
	/** not to be run, with all that is in it */
	skip: boolean;
	/** how long a test of it may take, where that was said, and whether it is three times that */
	timeout: number | undefined;
	slow: boolean;
}

interface Declared {
	title: string;
	body: Body;
	suite: Suite;
	skip: boolean;
}

const group = (title: string, parent?: Suite): Suite => ({
	title,
	parent,
	before: [],
	after: [],
	use: {},
	skip: false,
	timeout: undefined,
	slow: false
});

let suite = group('');
const tests: Declared[] = [];

/** Thrown by a test that says of itself that it is not to be run */
class Skipped extends Error {}

function it(title: string, body: Body, ...more: unknown[]): void {
	if (typeof body !== 'function' || more.length)
		refuse('test(title, details, body), with details,');
	tests.push({ title, body, suite, skip: false });
}

function describe(title: string | (() => void), declare?: () => void, skip = false): void {
	if (typeof title === 'function') return describe('', title, skip);
	if (typeof declare !== 'function') return refuse('test.describe(title, details, callback)');

	const parent = suite;
	suite = group(title, parent);
	suite.skip = skip;
	try {
		declare();
	} finally {
		suite = parent;
	}
}

/**
 * With a title and a body it declares a test that is not run. Without them it is said of the
 * test that is running, which ends there, or else of the group it is said in, for all of its
 * tests. A condition can come first, and the reason after it.
 */
function skip(...args: unknown[]): void {
	const [first, second] = args;
	if (typeof first === 'string' && typeof second === 'function') {
		tests.push({ title: first, body: second as Body, suite, skip: true });
	} else if (typeof first === 'function') {
		refuse('test.skip with a function that tells whether to skip');
	} else if (!args.length || first) {
		if (current.number) throw new Skipped();
		suite.skip = true;
	}
}

/** How long a test may take: the time of the test that is running, or of the tests of a group */
function allow(timeout: number): void {
	if (current.number) {
		// no time at all is no limit at all
		current.timeout = timeout;
		current.deadline = current.started + (timeout || Infinity);
	} else {
		suite.timeout = timeout;
	}
}

/** Three times the time, for the test that is running or for the tests of a group */
function slow(...args: unknown[]): void {
	if (typeof args[0] === 'function') refuse('test.slow with a function that tells whether it is');
	if (args.length && !args[0]) return;

	if (current.number) allow(current.timeout * 3);
	else suite.slow = true;
}

export const test = strict(
	'test',
	Object.assign(it, {
		describe: strict(
			'test.describe',
			Object.assign(describe, {
				skip: (title: string, declare: () => void) => describe(title, declare, true),
				fixme: (title: string, declare: () => void) => describe(title, declare, true)
			})
		),

		beforeEach: (body: Body): void => {
			suite.before.push(body);
		},
		/** Run after every test of the group, also after one that failed */
		afterEach: (body: Body): void => {
			suite.after.push(body);
		},

		/**
		 * What a group of tests asks of its pages. What a browser is started with is taken and
		 * passed over, since the browser is running already, and anything else is refused.
		 */
		use: (options: Use): void => {
			known('test.use', options, ['hasTouch', 'viewport', 'launchOptions']);
			if ('viewport' in options && !options.viewport) refuse('test.use({ viewport: null })');
			Object.assign(suite.use, options);
		},

		skip,
		fixme: skip,
		setTimeout: allow,
		slow,
		/** A part of a test with a name of its own, which here is only run */
		step: <Value>(_title: string, body: () => Value, options?: object): Value => {
			known('test.step', options, []);
			return body();
		},
		expect
	})
);

/** The groups a test is in, from the outside in */
function lineage(from: Suite): Suite[] {
	const suites: Suite[] = [];
	for (let at: Suite | undefined = from; at; at = at.parent) suites.unshift(at);
	return suites;
}

const titleOf = (entry: Declared) =>
	[...lineage(entry.suite).map((group) => group.title), entry.title].filter(Boolean).join(' › ');

/** How long a test may take, unless it says otherwise while it runs */
function timeoutOf(entry: Declared): number {
	const groups = lineage(entry.suite).reverse();
	const said = groups.find((group) => group.timeout !== undefined)?.timeout ?? TEST_TIMEOUT;
	return (said || Infinity) * (groups.some((group) => group.slow) ? 3 : 1);
}

/** `command`, given up on when it takes longer than `ms` */
function within<Value>(ms: number, command: Promise<Value>): Promise<Value> {
	return new Promise((done, failed) => {
		const timer = setTimeout(() => failed(new Error(`not done after ${ms}ms`)), ms);
		void command.then(done, failed).finally(() => clearTimeout(timer));
	});
}

/** Take the page out of the tab of the tests. A page that is stuck does not get long for it. */
const empty = () => within(EMPTY, tracked(ardia.page.goto('about:blank')));

/**
 * Get the tab of the tests ready for a test: empty, with the window that Playwright gives a
 * page, the mouse in its corner and nothing held.
 *
 * Playwright gives every test a page of its own, and here every test had a tab of its own
 * once. But Ardia keeps the page of a tab alive after the tab is closed, once the window of
 * that tab was given a size: such a page stays at work on whatever it does, for more than an
 * hour when it was looked at, and takes up memory until the machine runs short of it. A run
 * left as many of them behind as it had tests. So the tests of a run share one tab, which is
 * emptied before every test and when a script is over. Of the page of the test before nothing
 * is left then: not how far it was scrolled, and nothing it had going.
 *
 * A tab that was told of touches is the exception: it is emptied, closed and not used again.
 * What the browser keeps of the fingers of one test gets in the way of the next: after two
 * fingers were on the screen, the page of that tab hears of no touch any more.
 *
 * What is not kept apart is what the browser keeps beyond a page. A test of Playwright has a
 * profile of its own. Here the tests share the one profile of whoever runs them, with each
 * other, with other runs, and with that person: what a test puts into localStorage, a cookie
 * or the like is there for the next one, and what is there already is not taken away, as it is
 * not the tests' to delete. The same goes for what belongs to the tab, such as sessionStorage
 * and the pages there are to go back to. A test that keeps something clears it away itself.
 */
async function prepare(page: Page, use: Use): Promise<void> {
	const { state } = ardia;
	const { test } = page;

	// the one of the test before, or for the first test the one the runner has opened
	let tab = state.tab ?? config.spare;
	if (tab) {
		try {
			await browse(test, 'tab', tab);
			// what the test before held down is let go of first
			if (state.down) await browse(test, 'mouse', 'up', state.down);
			guard(test);
			await empty();
		} catch {
			// closed by whoever ran the tests before, or stuck with what the last test did in it
			tab = undefined;
		}
	}
	state.down = undefined;

	const touched = state.touch ? tab : undefined;
	if (!tab || touched || tab !== state.tab) {
		if (!tab || touched) tab = await openTab(test);
		state.tab = tab;
		state.size = undefined;
		state.touch = false;
		// before anything of a page runs, so that nothing it says is missed
		await browse(test, 'addinitscript', LISTEN);
	}
	if (touched) await browse(test, 'tab', 'close', touched).catch(() => undefined);

	// the window Playwright gives a page, unless the test asks for another
	const { width, height } = page.viewportSize();
	await resize(test, width, height);
	await browse(test, 'mouse', 'move', 0, 0);

	if (use.hasTouch) {
		const params = JSON.stringify({ enabled: true, maxTouchPoints: 5 });
		await browse(test, 'cdp', 'Emulation.setTouchEmulationEnabled', '--params', params);
		state.touch = true;
	}
}

/**
 * Run a part of a test for as long as the test has. Most of what a test waits for ends with
 * its time by itself, see `guard`, `ask` and `waitForTimeout`. What does not, such as a promise
 * of its own that never settles, is left to itself a moment later: false is for that.
 */
async function timed(
	part: () => Promise<void>,
	failed: (thrown: unknown) => void
): Promise<boolean> {
	let ended = false;
	let clock: ReturnType<typeof setInterval> | undefined;
	const over = new Promise<never>((_, reject) => {
		clock = setInterval(() => {
			if (halted) reject(new Error('The run was stopped.'));
			else if (Date.now() > current.deadline + GIVE) reject(new Error(late()));
		}, POLL);
	});

	try {
		await Promise.race([part().finally(() => (ended = true)), over]);
	} catch (thrown) {
		failed(thrown);
	} finally {
		clearInterval(clock);
	}
	return ended;
}

/** Run one test, returns what it came to */
async function one(index: number, entry: Declared): Promise<Result> {
	const suites = lineage(entry.suite);
	const title = titleOf(entry);
	if (entry.skip || suites.some((group) => group.skip)) {
		return { index, title, ok: true, skipped: true, ms: 0 };
	}

	const use = Object.assign({}, ...suites.map((group) => group.use)) as Use;
	const timeout = timeoutOf(entry);
	const started = Date.now();
	current = { number: ++count, started, timeout, deadline: started + timeout };

	const page = new Page(current.number, use.viewport ?? VIEWPORT);
	const fixtures: Fixtures = { page, request: requests(page) };
	// what is to be done after a test: for the group it is in first, the groups around that after
	const after = [...suites].reverse().flatMap((group) => group.after);
	let error: string | undefined;
	let skipped = false;
	const failed = (thrown: unknown) => {
		if (thrown instanceof Skipped) skipped = true;
		else error ??= messageOf(thrown);
	};

	const ended = await timed(async () => {
		await prepare(page, use);
		// The time of a test is its own. Getting a tab ready takes a moment here, more of it on a
		// machine that is busy, where a page is there at once for a test of Playwright.
		guard(page.test);
		current.started = Date.now();
		current.deadline = current.started + current.timeout;

		for (const group of suites) {
			for (const before of group.before) await before(fixtures);
		}
		await entry.body(fixtures);
	}, failed);

	if (after.length && ended && !halted) {
		// as in Playwright: also after a test that failed, with the time of a test to itself, and
		// each of them whatever became of the one before
		current.deadline = Date.now() + current.timeout;
		await timed(async () => {
			for (const hook of after) {
				try {
					await hook(fixtures);
				} catch (thrown) {
					failed(thrown);
				}
			}
		}, failed);
	} else if (after.length && !halted) {
		error = `${error ?? late()}\nWhat afterEach asks for was not done: the test did not end.`;
	}

	current = { number: 0, started: 0, timeout: TEST_TIMEOUT, deadline: Infinity };
	return {
		index,
		title,
		ok: error === undefined,
		skipped: (skipped && error === undefined) || undefined,
		error,
		ms: Date.now() - started
	};
}

/**
 * Ask the runner now and then whether the run goes on. Nothing can be said to a script once it
 * runs, and a script that is cut down in the middle of a command can leave a tab behind that
 * nobody knows of any more. So a run that is interrupted has its script come to an end by
 * itself, here. No answer three times in a row is a runner that is gone, which ends it too.
 */
async function watch(url: string, done: { over: boolean; wake?: () => void }): Promise<void> {
	for (let unanswered = 0; !done.over && !halted;) {
		try {
			const answer = await ardia.browse('read', '--http', url);
			unanswered = 0;
			if (answer?.text?.trim() === 'stop') halted = true;
		} catch (error) {
			if (++unanswered === 3) {
				lost = messageOf(error);
				halted = true;
			}
		}

		if (!done.over && !halted) {
			await new Promise<void>((wake) => {
				const timer = setTimeout(wake, WATCH);
				done.wake = () => {
					clearTimeout(timer);
					wake();
				};
			});
		}
	}
}

/**
 * Leave the tab of the tests without a page, when a script is over: the runner closes the tab
 * in the end, and what is closed with a page in it leaves that page behind, see `prepare`. A
 * run whose runner is gone closes the tab as well, as nobody else will.
 */
async function leave(): Promise<void> {
	const { state } = ardia;
	if (!state.tab) return;

	await settled();
	await empty().catch(() => undefined);
	if (lost) {
		await ardia.browse('tab', 'close', state.tab).catch(() => undefined);
		state.tab = undefined;
	}
}

/**
 * Run the tests that were declared, or `only` those with the given numbers, and tell the runner
 * of each as it goes, see `Told`. Not all of them may get their turn: the runner asks again for
 * the ones it has not heard of.
 */
export async function run(options: Options): Promise<string[] | undefined> {
	config = options;
	if (options.list) return tests.map(titleOf);

	const tell = (told: Told) => ardia.log(`${options.mark ?? ''}${JSON.stringify(told)}`);
	const done: { over: boolean; wake?: () => void } = { over: false };
	const watching = options.control ? watch(options.control, done) : undefined;
	let ran = 0;

	for (const [index, entry] of tests.entries()) {
		if (options.only && !options.only.includes(index)) continue;
		if (halted) break;
		// a test that the script may not have the time for is left to the next script
		if (ran && options.until && Date.now() + timeoutOf(entry) + MARGIN > options.until) break;

		ran += 1;
		tell({ start: index });
		const result = await one(index, entry);
		// a test that the end of the run cut short has not come to anything
		if (halted) break;
		tell({ result });

		// a command that is still under way would be at work in the tab of the next test
		if (!(await settled())) break;
	}

	await leave();
	if (lost) tell({ lost });
	done.over = true;
	done.wake?.();
	await watching;
	return undefined;
}
