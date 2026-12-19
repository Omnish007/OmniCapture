import 'dotenv/config';
import { startBackendServer } from './src/server/app';

async function startServer() {
  const backend = await startBackendServer({
    port: Number(process.env.PORT || 3000),
    host: '0.0.0.0',
  });
  console.log(`OmniCapture Studio listening on http://0.0.0.0:${backend.port}`);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
