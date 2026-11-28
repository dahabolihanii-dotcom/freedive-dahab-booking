import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import { db, initializeDatabase } from './server/db.js';
import { seedInitialData } from './server/seed.js';
import { bootstrapProductionOwner } from './server/production-bootstrap.js';
import { initializePublicDemoDatabase } from './server/public-demo.js';
import { apiRouter } from './server/api.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction && process.env.ALLOW_DEMO_LOGIN === 'true') {
    throw new Error('ALLOW_DEMO_LOGIN must be disabled in production.');
  }

  // Never insert local demo users or customer fixtures into a production database.
  initializeDatabase();
  if (process.env.PUBLIC_DEMO_MODE === 'true') {
    initializePublicDemoDatabase();
  } else if (isProduction) {
    bootstrapProductionOwner();
  } else {
    seedInitialData();
  }

  // Basic security and parsing middlewares
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Disable powered-by header
  app.disable('x-powered-by');

  // Mount API endpoints
  app.use('/api', apiRouter);

  // Health check endpoint
  app.get('/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({ status: 'healthy', database: 'connected', center: 'Freedive Dahab Operations & CRM ERP', time: new Date().toISOString() });
    } catch (error) {
      console.error('Health check could not query the database:', error);
      res.status(503).json({ status: 'unhealthy', database: 'unavailable', center: 'Freedive Dahab Operations & CRM ERP', time: new Date().toISOString() });
    }
  });

  if (!isProduction) {
    // In development mode, mount Vite dev server as middleware
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // In production mode, serve built static assets
    // The Vercel build writes Vite output to `public/` so the deployment can
    // serve those assets alongside the Express function. Local production
    // builds continue to use `dist/`.
    const clientBuildPath = path.resolve(__dirname, process.env.VERCEL ? 'public' : 'dist');
    app.use(express.static(clientBuildPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(clientBuildPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🌊 Freedive Dahab ERP Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting Freedive Dahab ERP server:', err);
  process.exit(1);
});
