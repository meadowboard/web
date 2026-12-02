// Development playground for @meadowboard/ui. Not shipped; the Playwright tests run against it.
import '../src/tokens/tokens.css';
import '../src/tokens/base.css';
import { createApp } from 'vue';
import Playground from './Playground.vue';

// `?dir=rtl` checks the right-to-left layout.
document.documentElement.dir = new URLSearchParams(location.search).get('dir') ?? 'ltr';

createApp(Playground).mount('#app');
