import dotenv from 'dotenv';
dotenv.config();
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import yaml from 'yamljs';
import passport from 'passport';
import app from './app.js';
import './auth/strategies/github.strategy.js';
import './auth/strategies/google.strategy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(passport.initialize());

// Swagger docs are optional — a missing/broken spec must not stop the API.
try {
  const swaggerDocument = yaml.load(path.resolve(__dirname, './docs/openapi.yaml'));
  const swaggerOptions = { explorer: true, customCss: '.swagger-ui .topbar { display: none }' };
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, swaggerOptions));
  console.log('[docs] Swagger UI available at /api-docs');
} catch (err) {
  console.warn('[docs] Skipping Swagger UI — failed to load docs/openapi.yaml:', err.message);
}

const PORT = Number(process.env.PORT) || 5000;

const server = app.listen(PORT, () => {
  console.log(`[server] InterviewIQ API running on port ${PORT}`);
});

// Interview turns wait on several sequential AI calls, so a request can idle
// well past Node's defaults. Keep sockets alive longer than the client does,
// otherwise the server closes a connection the client is about to reuse and
// the request dies with ECONNRESET.
server.keepAliveTimeout = 125_000;
server.headersTimeout   = 130_000;
server.requestTimeout   = 300_000;

const shutdown = (signal) => {
  console.log(`\n[server] ${signal} received, shutting down…`);
  server.close(() => process.exit(0));
  // Don't hang forever on lingering keep-alive sockets.
  setTimeout(() => process.exit(0), 10_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
