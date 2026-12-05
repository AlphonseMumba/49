import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// En développement, le serveur du jeu tourne sur le port 3000 (npm start à la racine).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
  build: { outDir: 'dist', sourcemap: false },
  test: { environment: 'node', include: ['test/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'], testTimeout: 20000 },
});
