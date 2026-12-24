import { defineConfig } from 'vite';
export default defineConfig({
  base: './', // relative, so the build runs from any folder
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
