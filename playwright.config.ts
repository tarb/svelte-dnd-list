import { defineConfig } from '@playwright/test';

const CI = !!process.env.CI;

// Locally the tests run in the Chrome that is installed, so there is nothing to download.
// CI runs them in the Chromium that `npx playwright install chromium` provides.
// Set PW_CHANNEL to pick one yourself.
const channel = process.env.PW_CHANNEL ?? (CI ? 'chromium' : 'chrome');

// The tests run against the production build of the demo site, the way GitHub Pages serves
// it. Set PW_BASE_URL to test a server that is already running instead, such as `npm run dev`:
// PW_BASE_URL=http://localhost:5173/ npm run test:e2e
const port = Number(process.env.PW_PORT ?? 4173);
const baseURL = process.env.PW_BASE_URL ?? `http://127.0.0.1:${port}/svelte-dnd-list/`;

// The tests in tests/lab have a page of their own, with lists that the demo site has no use
// for. Set PW_LAB_URL to test one that is already running, such as `npm run lab`.
const labPort = Number(process.env.PW_LAB_PORT ?? 4174);
const labURL = process.env.PW_LAB_URL ?? `http://127.0.0.1:${labPort}/`;
const lab = 'vite --config tests/lab/vite.config.ts';

const servers = [];
if (!process.env.PW_BASE_URL) {
	servers.push({
		command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
		url: baseURL,
		// docs/ is checked in, a test run should not rewrite it
		env: { PAGES_DIR: '.svelte-kit/test-pages' },
		reuseExistingServer: !CI,
		timeout: 120_000
	});
}
if (!process.env.PW_LAB_URL) {
	servers.push({
		command: `npx ${lab} build && npx ${lab} preview --host 127.0.0.1 --port ${labPort} --strictPort`,
		url: labURL,
		reuseExistingServer: !CI,
		timeout: 120_000
	});
}

export default defineConfig({
	testDir: 'tests',
	fullyParallel: true,
	forbidOnly: CI,
	retries: CI ? 1 : 0,
	reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: {
		// pages are opened with relative paths, so that the base path of the site applies
		baseURL,
		trace: 'retain-on-failure'
	},
	projects: [
		{ name: 'demo', testIgnore: 'lab/**', use: { browserName: 'chromium', channel } },
		{
			name: 'lab',
			testMatch: 'lab/**/*.spec.ts',
			use: { browserName: 'chromium', channel, baseURL: labURL }
		}
	],
	webServer: servers
});
