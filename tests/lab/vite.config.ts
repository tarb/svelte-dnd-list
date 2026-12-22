import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The lab is a page of lists that the browser tests try things on which the demo site has no
// use for: handlers that throw, lists inside of lists, a component from before runes, a
// custom element. It is an app of its own, so that none of it ends up in the demo site.
//
// `npm run lab` serves it for a look at it, the tests build it first. With LAB_LIB=dist its
// lists are the built package, as `npm run package` leaves it in dist/, instead of the source.
export default defineConfig({
	root: import.meta.dirname,
	resolve: {
		alias:
			process.env.LAB_LIB === 'dist'
				? { '#lib': resolve(import.meta.dirname, '../../dist/index.js') }
				: {}
	},
	// a cache of its own, so that it does not get in the way of the demo site's dev server
	cacheDir: '../../node_modules/.vite-lab',
	plugins: [
		svelte({
			configFile: false,
			preprocess: vitePreprocess({ script: true }),
			// styles go where the components are, which inside of a custom element is not the page
			emitCss: false,
			compilerOptions: { css: 'injected' }
		})
	],
	build: {
		outDir: '../../.svelte-kit/test-lab',
		emptyOutDir: true
	}
});
