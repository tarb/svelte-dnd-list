<script lang="ts">
	import type { Muppet } from './data';
	import { fly } from 'svelte/transition';

	interface Props {
		data: Muppet;
		compact: boolean;
		dragging: boolean;
		onRemove?: () => void;
	}

	let { data, compact, dragging, onRemove }: Props = $props();
</script>

<div class="card" class:compact class:dragging>
	<!-- data-dnd-handle makes the image the handle the card is dragged by -->
	<img data-dnd-handle draggable="false" src={data.image} alt={data.name} />
	{#if !compact}
		<div class="details" transition:fly={{ x: -200, y: 0, opacity: 1, duration: 100 }}>
			<p class="name">{data.name}</p>
			<a class="tag" href={`https://twitter.com/${data.twitter}`}>{`@${data.twitter}`}</a>

			<p class="stats">
				<strong>{Math.floor(data.followers / 1000)}K</strong> Followers
			</p>
		</div>
		<button aria-label="Back to the pool" onclick={onRemove}>
			<svg height="1em" width="1em" viewBox="-2 -2 50 50" focusable="false" role="presentation">
				<path
					fill="currentColor"
					d="M34.923,37.251L24,26.328L13.077,37.251L9.436,33.61l10.923-10.923L9.436,11.765l3.641-3.641L24,19.047L34.923,8.124l3.641,3.641L27.641,22.688L38.564,33.61L34.923,37.251z"
				/>
			</svg>
		</button>
	{/if}
</div>

<style>
	.card {
		--shadow-1: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
		--shadow-2: 0 3px 6px rgba(0, 0, 0, 0.16), 0 3px 6px rgba(0, 0, 0, 0.23);

		position: relative;
		background: #ffffff;
		display: flex;
		overflow: hidden;
		transition: all 0.1s ease-in-out;
		border-radius: 4px;
		box-sizing: border-box;
		box-shadow: var(--shadow-1);
	}
	.dragging {
		box-shadow: var(--shadow-2);
	}
	.compact {
		border-radius: 50px;
		width: 95px;
		height: 95px;
	}

	img {
		width: 100px;
		height: 100px;
		z-index: 5;
	}
	button {
		position: absolute;
		font-size: 16px;
		top: 5px;
		right: 5px;
		opacity: 0.5;
		outline: none;
		background: none;
		border: none;
	}
	button:hover {
		opacity: 1;
		cursor: pointer;
	}

	.details {
		padding: 8px;
	}
	.details p {
		margin: 0;
	}
	.details .name {
		font-weight: 500;
	}
	.details .tag {
		text-decoration: none;
		color: #323842;
		font-size: 12px;
	}
	.details .tag:hover {
		text-decoration: underline;
	}
	.details .stats {
		font-size: 12px;
		color: #323842;
		margin-top: 25px;
	}
</style>
