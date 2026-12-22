<script lang="ts">
	interface Props {
		color: string;
		/** to the list above or below, for a card that has one there */
		onup?: () => void;
		ondown?: () => void;
		/** along its list, for a card that is not at the end of it */
		onleft?: () => void;
		onright?: () => void;
	}

	let { color, onup, ondown, onleft, onright }: Props = $props();
</script>

<div class={`card ${color}`}>
	{#if onup}
		<button class="up" aria-label="Move up" onclick={onup}>
			<svg viewBox="0 0 24 24">
				<path d="m4 12 1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z" />
			</svg>
		</button>
	{/if}
	<!--
		A card that is at the end of its list keeps the button that got it there. It is only
		marked as disabled: a button that is disabled for real loses the focus, and whoever
		pressed it with the keyboard their place on the page.
	-->
	<button class="left" aria-label="Move left" aria-disabled={!onleft} onclick={onleft}>
		<svg viewBox="0 0 24 24">
			<path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
		</svg>
	</button>
	<button class="right" aria-label="Move right" aria-disabled={!onright} onclick={onright}>
		<svg viewBox="0 0 24 24">
			<path d="m12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />
		</svg>
	</button>
	{#if ondown}
		<button class="down" aria-label="Move down" onclick={ondown}>
			<svg viewBox="0 0 24 24">
				<path d="m20 12-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z" />
			</svg>
		</button>
	{/if}
</div>

<style>
	.card {
		position: relative;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
		outline: 1px black solid;
		cursor: grab;
		width: 80px;
		height: 80px;
	}
	.card.pink {
		background-color: #c47ada;
	}
	.card.cyan {
		background-color: #90baee;
	}
	.card.blue {
		background-color: #75bafa;
	}
	.card.green {
		background-color: #72d5bf;
	}
	.card.lime {
		background-color: #73de8c;
	}
	.card.yellow {
		background-color: #fbe66e;
	}
	.card.orange {
		background-color: #f5b969;
	}
	.card.red {
		background-color: #e06c75;
	}

	button {
		position: absolute;
		background: transparent;
		display: block;
		width: 33%;
		height: 33%;
		border: none;
		cursor: pointer;
	}
	button:focus-visible {
		outline: 2px solid black;
	}
	button[aria-disabled='true'] {
		opacity: 0.25;
		cursor: default;
	}
	button.up {
		top: 0;
		left: 33%;
	}
	button.down {
		bottom: 0;
		left: 33%;
	}
	button.right {
		right: 0;
		top: 33%;
	}
	button.left {
		left: 0;
		top: 33%;
	}
</style>
