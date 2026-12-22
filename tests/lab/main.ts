import { mount } from 'svelte';
import Lab from './Lab.svelte';
import Shapes from './Shapes.svelte';

const query = new URLSearchParams(location.search);
let target: Element | ShadowRoot = document.getElementById('app')!;
// `?shadow` puts everything inside of a custom element, where the document cannot see it
if (query.has('shadow')) {
	target = target.attachShadow({ mode: 'open' });
}

// `?shapes` is the page of lists that are laid out in ways that are easy to get wrong
mount(query.has('shapes') ? Shapes : Lab, { target });
// lets the tests know that the lists are there to be dragged
document.body.setAttribute('data-ready', '');
