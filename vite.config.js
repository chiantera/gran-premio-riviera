import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// La build produce un unico index.html autonomo, apribile anche senza server.
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { chunkSizeWarningLimit: 2000 } });
