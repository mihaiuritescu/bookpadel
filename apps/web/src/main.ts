import './styles/layers.css';
import 'virtual:tokens.css';
import './styles/main.css';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { i18n, loadInitialLocale } from './plugins/i18n.ts';
import { vuetify } from './plugins/vuetify.ts';
import { router } from './router/index.ts';

void loadInitialLocale().then(() =>
  createApp(App).use(createPinia()).use(i18n).use(vuetify).use(router).mount('#app'),
);
