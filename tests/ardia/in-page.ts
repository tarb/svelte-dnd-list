/**
 * The part of the Ardia runner that works inside of the page: finding elements the way the
 * locators of Playwright do, looking at them, and hearing what the page complains about. The
 * functions are sent to the page as their source, so they can not use anything from outside of
 * themselves.
 */

/** A pattern to look for, in a shape that can be sent to a page */
export interface Pattern {
	source: string;
	flags: string;
}

export type Wanted = string | Pattern;

/** One step of a locator: where to look next, or which of what was found to keep */
export type Step =
	| { type: 'css'; value: string }
	| {
			type: 'role';
			role: string;
			name: Wanted | undefined;
			exact: boolean;
			level: number | undefined;
	  }
	| { type: 'label' | 'alt' | 'text'; value: Wanted; exact: boolean }
	| { type: 'nth'; value: number }
	| { type: 'hasText' | 'hasNotText'; value: Wanted }
	| { type: 'has' | 'hasNot'; value: Step[] };

/** Something a page said: an error nobody caught, or a line of its console */
export type Complaint =
	{ kind: 'pageerror'; message: string } | { kind: 'console'; type: string; text: string };

/** What a page answers: a value, or that the element asked about is not there yet */
export interface Answer {
	value?: unknown;
	missing?: boolean;
	/** for an element that is there, and not yet fit for what was asked: what it is waited for */
	why?: string;
	/** the time there was for an answer was up before the page had one */
	late?: boolean;
	error?: string;
	events: Complaint[];
}

/**
 * Asks the page: what to ask and what to ask it with, as `pack` makes it, and how long the
 * answer may take. The answer is an `Answer`, packed the same way.
 */
export type Ask = (name: string, args: string, time: number) => Promise<string>;

declare global {
	interface Window {
		__ardiaEvents?: Complaint[];
		__ardiaPage?: Ask;
		/** has the page hear of the requests that failed just now, before it is asked about them */
		__ardiaHeard?: () => void;
		/** the distance the next turn of the wheel was asked to be, see `listen` */
		__ardiaWheel?: { x: number; y: number };
	}
}

/**
 * A value as text, to send it from a script to a page or back. That is JSON, with what JSON has
 * no words for put into an object that names it: undefined, NaN, the infinities, -0, dates and
 * patterns arrive as what they were, the way they do in Playwright.
 */
export function pack(value: unknown): string {
	const named = (name: string, more: object = {}) => ({ '~ardia': name, ...more });

	return JSON.stringify({ value }, function (this: Record<string, unknown>, key: string, made) {
		// `made` has been through toJSON already, which turns a date into text
		const inner = this[key];

		if (inner === undefined) return named('undefined');
		if (typeof inner === 'bigint') return named('bigint', { digits: inner.toString() });
		if (typeof inner === 'number') {
			if (Number.isNaN(inner)) return named('NaN');
			if (!Number.isFinite(inner)) return named(inner > 0 ? 'Infinity' : '-Infinity');
			if (Object.is(inner, -0)) return named('-0');
		}
		if (inner instanceof Date) {
			const time = inner.getTime();
			return named('date', { time: Number.isNaN(time) ? null : time });
		}
		if (inner instanceof RegExp) {
			return named('regexp', { source: inner.source, flags: inner.flags });
		}
		return made as unknown;
	});
}

/** The value that `pack` made a text of */
export function unpack(text: string): unknown {
	const revive = (inner: unknown): unknown => {
		if (Array.isArray(inner)) return inner.map(revive);
		if (inner === null || typeof inner !== 'object') return inner;

		const bag = inner as Record<string, unknown>;
		switch (bag['~ardia']) {
			case 'undefined':
				return undefined;
			case 'NaN':
				return NaN;
			case 'Infinity':
				return Infinity;
			case '-Infinity':
				return -Infinity;
			case '-0':
				return -0;
			case 'bigint':
				return BigInt(bag.digits as string);
			case 'date':
				return new Date(bag.time === null ? NaN : (bag.time as number));
			case 'regexp':
				return new RegExp(bag.source as string, bag.flags as string);
		}
		for (const key of Object.keys(bag)) bag[key] = revive(bag[key]);
		return bag;
	};

	return (revive(JSON.parse(text)) as { value: unknown }).value;
}

export function inPage(pack: (value: unknown) => string, unpack: (text: string) => unknown): Ask {
	const LATE = Symbol('late');
	const normal = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

	/** Thrown for an element that is waited for: it is not there yet, or not yet as it has to be */
	class Waiting extends Error {}

	/**
	 * The roles that are told here. The first ones are those an element can have without
	 * saying so, see `implicit`. The others no element of HTML has by itself, so that the `role`
	 * attribute is all there is to them. Any other role is refused: it would only be found
	 * where it is spelled out, and not on the elements that have it anyway, as a table row has.
	 */
	const ROLES = [
		...['button', 'checkbox', 'heading', 'img', 'link', 'list', 'listitem', 'radio', 'row'],
		...['textbox', 'alert', 'alertdialog', 'application', 'feed', 'grid', 'log', 'marquee'],
		...['menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'note'],
		...['scrollbar', 'switch', 'tab', 'tablist', 'tabpanel', 'timer', 'toolbar', 'tooltip'],
		...['tree', 'treegrid', 'treeitem']
	];
	/** The roles whose name is the text inside of them, when nothing else names them */
	const NAMED_BY_CONTENT = [
		...['button', 'checkbox', 'heading', 'link', 'menuitem', 'menuitemcheckbox'],
		...['menuitemradio', 'radio', 'row', 'switch', 'tab', 'tooltip', 'treeitem']
	];

	/** `root` and every open shadow root below it, which is how far a selector reaches */
	function scopes(root: ParentNode): ParentNode[] {
		const found = [root];
		const walk = (node: ParentNode) => {
			for (const el of node.querySelectorAll('*')) {
				if (el.shadowRoot) {
					found.push(el.shadowRoot);
					walk(el.shadowRoot);
				}
			}
		};
		// what is looked for from an element is also looked for in the shadow root it has itself
		if (root instanceof Element && root.shadowRoot) {
			found.push(root.shadowRoot);
			walk(root.shadowRoot);
		}
		walk(root);
		return found;
	}

	function all(root: ParentNode, selector: string): Element[] {
		if (selector.includes(':scope')) {
			// only an element knows what `:scope` is, and only among what is its own
			const found = [...root.querySelectorAll(selector)];
			// to Playwright the element itself is one of them, which is what `:scope.name` asks for
			if (root instanceof Element && root.matches(selector)) found.unshift(root);
			return found;
		}

		const found: Element[] = [];
		for (const scope of scopes(root)) {
			for (const el of scope.querySelectorAll(selector)) {
				if (!found.includes(el)) found.push(el);
			}
		}
		return found;
	}

	function matches(text: string | null, wanted: Wanted, exact: boolean): boolean {
		// a pattern is tried on the text as it is, white space and all
		if (typeof wanted !== 'string') return new RegExp(wanted.source, wanted.flags).test(text ?? '');
		if (exact) return normal(text) === normal(wanted);
		return normal(text).toLowerCase().includes(normal(wanted).toLowerCase());
	}

	/** Not there as far as assistive technology goes, which is how roles are looked for */
	function hidden(el: Element): boolean {
		return (
			!!el.closest('[aria-hidden="true"]') || !el.checkVisibility({ visibilityProperty: true })
		);
	}

	/** The role an element has without saying so, for the roles that are told here */
	function implicit(el: Element): string | null {
		const tag = el.tagName.toUpperCase();
		if (/^H[1-6]$/.test(tag)) return 'heading';

		switch (tag) {
			case 'BUTTON':
				return 'button';
			case 'A':
			case 'AREA':
				return el.hasAttribute('href') ? 'link' : null;
			case 'IMG':
				// a picture without a text for those who can not see it is there for show
				return el.getAttribute('alt') === '' && !el.getAttribute('title') ? 'presentation' : 'img';
			case 'SVG':
				return 'img';
			case 'UL':
			case 'OL':
			case 'MENU':
				return 'list';
			case 'LI':
				return 'listitem';
			case 'TR':
				return 'row';
			case 'TEXTAREA':
				return 'textbox';
			case 'INPUT': {
				const { type, list } = el as HTMLInputElement;
				if (['button', 'submit', 'reset', 'image', 'file'].includes(type)) return 'button';
				if (type === 'checkbox' || type === 'radio') return type;
				// these have a role that is not told here, and the one that has a list of choices too
				if (['hidden', 'number', 'range', 'search'].includes(type) || list) return null;
				return 'textbox';
			}
		}
		return null;
	}

	/** The role of an element: the one it says it has, before the one it has by being what it is */
	function roleOf(el: Element): string | null {
		const said = (el.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0];
		return said || implicit(el);
	}

	/** The level of a heading, or of something that says it has one */
	function levelOf(el: Element): number {
		const heading = /^H([1-6])$/.exec(el.tagName.toUpperCase());
		if (heading) return Number(heading[1]);

		const said = Number(el.getAttribute('aria-level') ?? NaN);
		return Number.isInteger(said) && said >= 1 ? said : 0;
	}

	/** The elements that the ids in an attribute of `el` stand for */
	function referred(el: Element, attribute: string): Element[] {
		const root = el.getRootNode() as Document | ShadowRoot;
		return (el.getAttribute(attribute) ?? '')
			.split(/\s+/)
			.filter(Boolean)
			.map((id) => root.getElementById(id))
			.filter((found) => found !== null);
	}

	/** The text inside of an element as it names it: without what is hidden, with what pictures say */
	function content(el: Element): string {
		let text = '';
		for (const node of el.childNodes) {
			if (node.nodeType === Node.TEXT_NODE) {
				text += node.textContent ?? '';
			} else if (node instanceof Element && !hidden(node)) {
				const inner =
					node.getAttribute('aria-label')?.trim() ||
					(node.tagName === 'IMG' ? (node.getAttribute('alt') ?? '') : content(node));
				// what is not part of the line is a word of its own
				const inline = getComputedStyle(node).display === 'inline' && node.tagName !== 'BR';
				text += inline ? inner : ` ${inner} `;
			}
		}
		return text;
	}

	/**
	 * The name assistive technology has for an element, which is what a role is asked for with.
	 * This is the short of how a browser works it out: what the element is labelled by, then
	 * what it says its label is, then what HTML has for it (the value of a button that is an
	 * input, the label of a field, the alternative text of a picture), then for the roles that
	 * are named by it the text inside, then the title.
	 */
	function nameOf(el: Element, role: string): string {
		const labelledBy = normal(
			referred(el, 'aria-labelledby')
				.map((label) => label.textContent ?? '')
				.join(' ')
		);
		if (labelledBy) return labelledBy;

		const label = normal(el.getAttribute('aria-label'));
		if (label) return label;

		const tag = el.tagName.toUpperCase();
		const title = normal(el.getAttribute('title'));
		if (tag === 'IMG') return normal(el.getAttribute('alt')) || title;
		if (tag === 'SVG') return normal(el.querySelector(':scope > title')?.textContent) || title;

		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
			const field = el as HTMLInputElement;
			if (tag === 'INPUT' && ['button', 'submit', 'reset'].includes(field.type)) {
				const fallback = { submit: 'Submit', reset: 'Reset' }[field.type] ?? title;
				return normal(field.value) || fallback;
			}

			const labels = normal([...(field.labels ?? [])].map((item) => item.textContent).join(' '));
			if (labels) return labels;
			if (tag !== 'BUTTON') return title || normal(el.getAttribute('placeholder'));
		}

		return (NAMED_BY_CONTENT.includes(role) ? normal(content(el)) : '') || title;
	}

	/** What an element is labelled with, the way `getByLabel` goes by it */
	function labelsOf(el: Element): string[] {
		const labelledBy = referred(el, 'aria-labelledby');
		if (labelledBy.length) return labelledBy.map((label) => label.textContent ?? '');

		const label = el.getAttribute('aria-label');
		if (label?.trim()) return [label];
		return [...((el as HTMLInputElement).labels ?? [])].map((item) => item.textContent ?? '');
	}

	/** The elements that have the text themselves, and not just something inside of them */
	function withText(root: ParentNode, wanted: Wanted, exact: boolean): Element[] {
		return all(root, '*').filter(
			(el) =>
				!['SCRIPT', 'STYLE', 'HEAD', 'HTML', 'BODY'].includes(el.tagName) &&
				matches(el.textContent, wanted, exact) &&
				![...el.children].some((child) => matches(child.textContent, wanted, exact))
		);
	}

	/** The elements a locator stands for, in the order they are in the page */
	function resolve(steps: Step[], roots: ParentNode[] = [document]): Element[] {
		let nodes = roots;
		let found: Element[] = [];

		const each = (find: (root: ParentNode) => Element[]) => {
			const next: Element[] = [];
			for (const root of nodes) {
				for (const el of find(root)) {
					if (!next.includes(el)) next.push(el);
				}
			}
			return next;
		};

		for (const step of steps) {
			switch (step.type) {
				case 'css':
					found = each((root) => all(root, step.value));
					break;
				case 'role': {
					const { role, name, level, exact } = step;
					if (!ROLES.includes(role)) {
						throw new Error(
							`getByRole: the role "${role}" is not one that is told when the tests run in Ardia ` +
								`(tests/ardia/in-page.ts). These are: ${ROLES.join(', ')}`
						);
					}
					found = each((root) =>
						all(root, '*').filter(
							(el) =>
								roleOf(el) === role &&
								!hidden(el) &&
								(level === undefined || levelOf(el) === level) &&
								(name === undefined || matches(nameOf(el, role), name, exact))
						)
					);
					break;
				}
				case 'label':
					found = each((root) =>
						all(root, '*').filter((el) =>
							labelsOf(el).some((label) => matches(label, step.value, step.exact))
						)
					);
					break;
				case 'alt':
					found = each((root) =>
						all(root, '[alt]').filter((el) =>
							matches(el.getAttribute('alt'), step.value, step.exact)
						)
					);
					break;
				case 'text':
					found = each((root) => withText(root, step.value, step.exact));
					break;
				case 'nth': {
					// counted from the end when it is negative
					const index = step.value < 0 ? found.length + step.value : step.value;
					found = index >= 0 && index < found.length ? [found[index]] : [];
					break;
				}
				case 'hasText':
					found = found.filter((el) => matches(el.textContent, step.value, false));
					break;
				case 'hasNotText':
					found = found.filter((el) => !matches(el.textContent, step.value, false));
					break;
				case 'has':
					found = found.filter((el) => resolve(step.value, [el]).length > 0);
					break;
				case 'hasNot':
					found = found.filter((el) => resolve(step.value, [el]).length === 0);
					break;
			}
			nodes = found;
		}

		return found;
	}

	/** The one element a locator stands for: none yet is something to wait for, two is a mistake */
	function one(steps: Step[]): HTMLElement {
		const found = resolve(steps);
		if (!found.length) throw new Waiting();
		if (found.length > 1) {
			throw new Error(`strict mode violation: the locator resolved to ${found.length} elements`);
		}
		return found[0] as HTMLElement;
	}

	function focused(): Element | null {
		let el = document.activeElement;
		while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
		return el;
	}

	/** There to be seen, which to Playwright is a box that is not empty, in neither direction */
	function visible(el: Element): boolean {
		const rect = el.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0 && el.checkVisibility({ visibilityProperty: true });
	}

	/** In full view: in the window, and in every box that cuts off what does not fit into it */
	function inView(el: Element): boolean {
		const rect = el.getBoundingClientRect();
		const inside = (box: { top: number; left: number; bottom: number; right: number }) =>
			rect.top >= box.top &&
			rect.left >= box.left &&
			rect.bottom <= box.bottom &&
			rect.right <= box.right;

		if (!inside({ top: 0, left: 0, bottom: innerHeight, right: innerWidth })) return false;
		for (let box = above(el); box; box = above(box)) {
			const { overflowX, overflowY } = getComputedStyle(box);
			const cuts = overflowX !== 'visible' || overflowY !== 'visible';
			if (cuts && !inside(box.getBoundingClientRect())) return false;
		}
		return true;
	}

	const disabled = (el: Element) =>
		el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true';

	/** What the mouse hits at a point of the window, however deep in shadow roots that is */
	function hitAt(x: number, y: number): Element | null {
		let hit = document.elementFromPoint(x, y);
		while (hit?.shadowRoot) {
			const inner = hit.shadowRoot.elementFromPoint(x, y);
			if (!inner || inner === hit) break;
			hit = inner;
		}
		return hit;
	}

	/** What an element is inside of, also when that is by way of a slot or of a shadow root */
	const above = (el: Element): Element | null =>
		el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null;

	/** Whether `el` is `target` or inside of it */
	function within(el: Element | null, target: Element): boolean {
		for (let at = el; at; at = above(at)) {
			if (at === target) return true;
		}
		return false;
	}

	const describe = (el: Element) =>
		`<${[
			el.tagName.toLowerCase(),
			...['id', 'class']
				.filter((name) => el.getAttribute(name))
				.map((name) => `${name}="${el.getAttribute(name)}"`)
		].join(' ')}>`;

	/** A function of a test, which got here as its source */
	const made = (source: string) => (0, eval)(`(${source})`) as (...args: unknown[]) => unknown;

	const api: Record<string, (...args: never[]) => unknown> = {
		count: (steps: Step[]) => resolve(steps).length,
		texts: (steps: Step[]) => resolve(steps).map((el) => el.textContent ?? ''),
		attributes: (steps: Step[], name: string) => resolve(steps).map((el) => el.getAttribute(name)),
		innerText: (steps: Step[]) => one(steps).innerText,
		innerTexts: (steps: Step[]) => resolve(steps).map((el) => (el as HTMLElement).innerText),
		box(steps: Step[]) {
			const el = one(steps);
			const { x, y, width, height } = el.getBoundingClientRect();
			// only what is not laid out at all has no box, something without a height has one
			const laidOut = (width > 0 || height > 0) && el.checkVisibility({ visibilityProperty: true });
			return laidOut ? { x, y, width, height } : null;
		},
		state(steps: Step[]) {
			const el = one(steps);
			return {
				focused: focused() === el,
				disabled: disabled(el),
				enabled: !disabled(el),
				visible: visible(el),
				checked: (el as HTMLInputElement).checked === true
			};
		},
		/**
		 * Where to press an element, having brought it into view the way a click does: inside of
		 * whatever scrolls, and only when it is not in full view already. A click waits for an
		 * element that can be seen, that is not disabled, and that is what the mouse hits there.
		 * One that is forced presses whatever is there.
		 */
		point(steps: Step[], force: boolean) {
			const el = one(steps);
			if (!force && !visible(el)) throw new Waiting('to be visible');
			if (!force && disabled(el)) throw new Waiting('to be enabled');

			if (!inView(el))
				el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
			const rect = el.getBoundingClientRect();
			const x = rect.x + rect.width / 2;
			const y = rect.y + rect.height / 2;

			if (!force) {
				const hit = hitAt(x, y);
				// what is inside of a button or of a link is pressed by pressing that
				const target = el.closest('button, [role="button"], a, [role="link"]') ?? el;
				if (!within(hit, target)) {
					throw new Waiting(
						`to be what is pressed in its middle, where ${hit ? describe(hit) : 'nothing'} is`
					);
				}
			}
			return { x, y };
		},
		focus: (steps: Step[]) => one(steps).focus(),
		reveal(steps: Step[]) {
			// not in every browser, which is no concern where the browser is Ardia
			(
				one(steps) as HTMLElement & { scrollIntoViewIfNeeded(center?: boolean): void }
			).scrollIntoViewIfNeeded(true);
		},
		/** The next turn of the wheel is one that the tests make, see `listen` */
		wheel(x: number, y: number) {
			window.__ardiaWheel = { x, y };
		},
		/** Whether that turn of the wheel is still to come */
		unturned: () => window.__ardiaWheel !== undefined,
		evaluate: (steps: Step[], source: string, arg: unknown) => made(source)(one(steps), arg),
		evaluateAll: (steps: Step[], source: string, arg: unknown) => made(source)(resolve(steps), arg),
		run: (source: string, arg: unknown) => made(source)(arg),
		expression: (source: string) => (0, eval)(source) as unknown,
		fetch: (address: string) => fetch(address).then((response) => response.text()),
		style(content: string) {
			const style = document.createElement('style');
			style.textContent = content;
			document.head.appendChild(style);
		}
	};

	const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

	/** An answer, with what the page has said since it was last asked */
	const answer = (said: Omit<Answer, 'events'>): string => {
		window.__ardiaHeard?.();
		const events = (window.__ardiaEvents ?? []).splice(0);
		try {
			return pack({ ...said, events });
		} catch (error) {
			// a value that can not be sent, such as one that holds itself
			return pack({ error: messageOf(error), events });
		}
	};

	return async (name, args, time) => {
		// What a test asks may never come, such as a promise that does not settle. Ardia would stop
		// the whole script over that after a minute, so the wait ends here, when the test is over.
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<typeof LATE>((done) => {
			timer = setTimeout(() => done(LATE), Math.min(time, 2 ** 31 - 1));
		});

		try {
			const value = await Promise.race([api[name](...(unpack(args) as never[])), late]);
			return answer(value === LATE ? { late: true } : { value });
		} catch (error) {
			if (error instanceof Waiting) return answer({ missing: true, why: error.message });
			return answer({ error: messageOf(error) });
		} finally {
			clearTimeout(timer);
		}
	};
}

/**
 * Keeps what a page says, for `page.on` of a test: errors nobody caught, the lines of its
 * console, and the requests that failed, which a browser logs as errors itself. It is run
 * before anything of the page is.
 */
export function listen(): void {
	if (window.__ardiaEvents) return;

	const events: Complaint[] = (window.__ardiaEvents = []);
	const text = (args: unknown[]) =>
		args
			.map((arg) => {
				if (typeof arg === 'string') return arg;
				if (arg instanceof Error) return arg.stack || arg.message;
				try {
					return JSON.stringify(arg);
				} catch {
					return String(arg);
				}
			})
			.join(' ');

	for (const [method, type] of [
		['error', 'error'],
		['warn', 'warning'],
		['log', 'log'],
		['info', 'info'],
		['debug', 'debug']
	] as const) {
		const original = console[method].bind(console);
		console[method] = (...args: unknown[]) => {
			events.push({ kind: 'console', type, text: text(args) });
			original(...args);
		};
	}

	addEventListener('error', (event) => {
		const error: unknown = event.error;
		events.push({
			kind: 'pageerror',
			message: error instanceof Error ? error.message : event.message
		});
	});
	addEventListener('unhandledrejection', (event) => {
		const reason: unknown = event.reason;
		events.push({
			kind: 'pageerror',
			message: reason instanceof Error ? reason.message : String(reason)
		});
	});

	/*
	 * A request that fails is an error in the console of a browser, "Failed to load resource",
	 * and so it is to Playwright. A page does not get to read that line, and neither does
	 * `ardia browse console`, so it is made up here from what a page can tell: the status of
	 * what it loaded, the elements that did not load, and the requests that got no answer.
	 */
	const failed = new Set<string>();
	const fail = (address: string, reason: string) => {
		if (failed.has(address)) return;
		failed.add(address);
		events.push({
			kind: 'console',
			type: 'error',
			text: `Failed to load resource: ${reason} (${address})`
		});
	};
	const absolute = (address: string) => {
		try {
			return new URL(address, document.baseURI).href;
		} catch {
			return address;
		}
	};

	const loaded = (entries: PerformanceEntry[]) => {
		for (const entry of entries as PerformanceResourceTiming[]) {
			if (entry.responseStatus >= 400) {
				fail(entry.name, `the server responded with a status of ${entry.responseStatus}`);
			}
		}
	};
	const observer = new PerformanceObserver((list) => loaded(list.getEntries()));
	observer.observe({ type: 'resource', buffered: true });
	// what was loaded is told a moment later: this has it told now
	const heard = (window.__ardiaHeard = () => loaded(observer.takeRecords()));

	// a picture, a script or a style sheet that did not load, which is only heard on the way down
	addEventListener(
		'error',
		(event) => {
			const target = event.target as Partial<HTMLImageElement & HTMLLinkElement> | null;
			const address = target?.currentSrc || target?.src || target?.href;
			if (!address || !(event.target instanceof Element)) return;

			heard();
			const [answer] = performance.getEntriesByName(address, 'resource').slice(-1);
			const status = (answer as PerformanceResourceTiming | undefined)?.responseStatus ?? 0;
			// what did come, and was of no use to the element, is no error of the request
			if (status < 200 || status >= 400) fail(address, 'the request got no answer');
		},
		true
	);

	// A request that got no answer at all. The page gets the same promise in every way that
	// matters to it: one that fails as the request did, and that says so when nobody catches it.
	const request = window.fetch.bind(window);
	window.fetch = (...args: Parameters<typeof fetch>) =>
		request(...args).then(
			(response) => response,
			(error: unknown) => {
				// what Chromium says of a request that did not get through, not of one that was called off
				if (error instanceof TypeError && error.message === 'Failed to fetch') {
					const [resource] = args;
					heard();
					fail(
						absolute(resource instanceof Request ? resource.url : String(resource)),
						'the request got no answer'
					);
				}
				throw error;
			}
		);

	// the same for the older way to make a request, which says where it goes when it is opened
	// eslint-disable-next-line @typescript-eslint/unbound-method -- called on the request it is for
	const open = XMLHttpRequest.prototype.open;
	XMLHttpRequest.prototype.open = function (
		this: XMLHttpRequest,
		...args: Parameters<typeof open>
	) {
		this.addEventListener('error', () => {
			heard();
			fail(absolute(String(args[1])), 'the request got no answer');
		});
		open.apply(this, args);
	} as typeof open;

	/*
	 * A wheel that the tests turn tells the page a distance that is counted in the pixels of
	 * the screen, where a tab that is not on the screen has pixels of its own: on a screen with
	 * two pixels to a point, the event says twice of what was asked, while the page scrolls by
	 * what was asked. So the event of such a turn is given the distance it was asked to be.
	 */
	addEventListener(
		'wheel',
		(event) => {
			const asked = window.__ardiaWheel;
			if (!asked || !event.isTrusted) return;

			window.__ardiaWheel = undefined;
			Object.defineProperties(event, {
				deltaX: { value: asked.x },
				deltaY: { value: asked.y },
				wheelDeltaX: { value: -asked.x },
				wheelDeltaY: { value: -asked.y },
				wheelDelta: { value: -(asked.y || asked.x) }
			});
		},
		true
	);
}
