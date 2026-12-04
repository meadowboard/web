// Development playground for @meadowboard/ui. Not shipped; the Playwright tests run against it.
import '../src/tokens/tokens.css';
import '../src/tokens/base.css';
import { createApp } from 'vue';
import Playground from './Playground.vue';

const params = new URLSearchParams(location.search);
// `?dir=rtl` checks the right-to-left layout.
document.documentElement.dir = params.get('dir') ?? 'ltr';
// `?density=compact` or `?density=comfortable` overrides the default density.
const density = params.get('density');
if (density) document.documentElement.dataset.density = density;

createApp(Playground).mount('#app');
