import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import authRoutes from './auth/auth.routes.js';
import interviewRoutes from './interview/interview.routes.js';
import reportRoutes from './report/report.routes.js';
import codingRoutes from './coding/coding.routes.js';
import scheduledRoutes from './scheduled/scheduled.routes.js';

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

// Code snapshots and transcript payloads can be sizable — allow 5MB.
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());

// ── Routes ────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/interviews', interviewRoutes);
app.use('/api/reports',    reportRoutes);
app.use('/api/coding',     codingRoutes);
app.use('/api/scheduled',  scheduledRoutes);


// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

// 404 for unknown API routes (never falls through to the SPA)
app.use('/api', (_req, res) => res.status(404).json({ error: 'Route not found' }));

// Central error handler — keeps stack traces out of API responses
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  // Multer rejects oversized uploads with a code rather than an HTTP status.
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Recording is too large. Please keep answers under two minutes.' });
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Unexpected file upload' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }

  const status = err.status || 500;
  if (status >= 500) console.error('Unhandled error:', err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

export default app;
