import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRoutes from './auth/auth.routes.js';
import interviewRoutes from './interview/interview.routes.js';
import reportRoutes from './report/report.routes.js';
import codingRoutes from './coding/coding.routes.js';

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Routes ────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/interviews', interviewRoutes);
app.use('/api/reports',    reportRoutes);
app.use('/api/coding',     codingRoutes);

// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

export default app;
