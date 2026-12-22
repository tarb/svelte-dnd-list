<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount, type Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	// lets the browser tests know that the lists are there to be dragged
	onMount(() => document.body.setAttribute('data-ready', ''));

	const examples = [
		{ route: '/', title: 'Tier list' },
		{ route: '/simple', title: 'Simple' },
		{ route: '/variable', title: 'Variable sizes' },
		{ route: '/scroll', title: 'Scrolling' },
		{ route: '/programatic', title: 'Programmatic' },
		{ route: '/board', title: 'Board' },
		{ route: '/groups', title: 'Restricting drops' },
		{ route: '/axis', title: 'Lock axis' },
		{ route: '/copy', title: 'Copy' },
		{ route: '/live', title: 'Live data' }
	] as const;
</script>

<nav>
	<a class="home" href="https://github.com/tarb/svelte-dnd-list">svelte-dnd-list</a>
	{#each examples as { route, title } (route)}
		<a href={resolve(route)} aria-current={page.route.id === route ? 'page' : undefined}>
			{title}
		</a>
	{/each}
</nav>

{@render children()}

<style>
	:root {
		background: #f9f9f9;
		font-family: sans-serif;
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 18px;
		padding: 4px 0 12px;
		font-size: 14px;
	}
	nav a {
		color: #323842;
		text-decoration: none;
	}
	nav a:hover,
	nav a[aria-current] {
		text-decoration: underline;
	}
	nav .home {
		font-weight: 600;
	}
</style>
