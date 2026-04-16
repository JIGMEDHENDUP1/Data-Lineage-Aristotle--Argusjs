import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'
import { tryInitArgus } from '@/services/argusClient'

// Eagerly attempt ArgusJS initialization when inside an Aristotle iframe.
// This is non-blocking — the app works regardless of whether ArgusJS succeeds.
tryInitArgus()

createApp(App).use(router).mount('#app')
