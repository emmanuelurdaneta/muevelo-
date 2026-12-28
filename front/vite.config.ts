import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// "npm run dev" abre el backoffice en http://localhost:5173/admin/ y le pide los datos al servidor de siempre.
const SERVIDOR = 'http://localhost:3000';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  build: {assetsInlineLimit: 0},
  server: {proxy: {'/api': SERVIDOR, '/foto': SERVIDOR}, fs: {allow: ['..']}},
});
