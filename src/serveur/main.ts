import { createGameServer } from './server.js';

const port = Number(process.env.PORT ?? 3000);
const origins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const server = createGameServer({ corsOrigin: origins.length > 0 ? origins : undefined });
await server.listen(port);
console.log(`Jeu 49 : serveur prêt sur http://localhost:${port}  (page de test : /debug, santé : /health)`);
if (!server.hasClient) {
  console.log("Interface non compilée : lance « npm run install:client » puis « npm run build:client » (ou « npm run start:prod »). La page de test /debug fonctionne déjà.");
}
if (origins.length === 0) console.log('CORS_ORIGIN non défini : seules les pages servies par ce serveur peuvent se connecter.');

async function stop() {
  console.log('Arrêt du serveur…');
  await server.close();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
