import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * A name for what the demo site is built from. SvelteKit would use the time of the build, which
 * makes every file of the site in docs/ different each time it is built, changed or not.
 */
function sourceVersion(): string {
	// wherever the build is started from
	const root = import.meta.dirname;
	const hash = createHash('sha256');
	const files = ['src', 'static']
		.flatMap((dir) =>
			readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
				// what the system leaves lying around and the unit tests are not part of the site
				.filter((entry) => entry.isFile() && !/^\.|\.test\.ts$/.test(entry.name))
				.map((entry) => relative(root, join(entry.parentPath, entry.name)))
		)
		.concat('package.json', 'package-lock.json', 'vite.config.ts')
		// the same name on every system
		.map((file) => file.replaceAll('\\', '/'))
		.sort();

	for (const file of files) hash.update(file).update(readFileSync(join(root, file)));
	return hash.digest('hex').slice(0, 12);
}

// `vite build` and `vite preview` run in mode "production", `vite dev` in "development"
// and vitest in "test"
export default defineConfig(({ mode }) => ({
	plugins: [
		sveltekit({
			// The package ships its component as plain JavaScript, with the types next to it.
			// Whatever version of Svelte 5 compiles it then has no TypeScript to deal with.
			preprocess: vitePreprocess({ script: true }),
			compilerOptions: {
				// everything in this repo is written with runes, dependencies decide for themselves
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// The demo site is prerendered into docs/, which is checked in and served by GitHub
			// Pages. The browser tests build it somewhere else, so that they leave docs/ alone.
			adapter: adapter({ pages: process.env.PAGES_DIR ?? 'docs' }),
			paths: {
				// GitHub Pages serves the site from https://tarb.github.io/svelte-dnd-list
				base: mode === 'production' ? '/svelte-dnd-list' : ''
			},
			version: { name: sourceVersion() },
			prerender: {
				// the pages of the demo are all there is, a page that cannot be built fails the build
				crawl: false,
				entries: ['*']
			}
		})
	],
	test: {
		// unit tests for the parts that do not need a browser, the rest is in tests/
		environment: 'node',
		include: ['src/**/*.{test,spec}.ts'],
		expect: { requireAssertions: true }
	}
}));
