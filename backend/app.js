import express from 'express';
import authRoutes from './auth/auth.routes.js';
// import interviewRoutes from './interview/interview.routes.js';

const app = express();

app.use(express.json());

app.use('/api/auth', authRoutes);
//app.use('/api/interviews', interviewRoutes);

export default app;
