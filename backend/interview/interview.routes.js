import express from 'express';
import multer from 'multer';
import authMiddleware from '../middleware/auth.middleware.js';
import {
  startInterviewController,
  replyController,
  finishInterviewController,
  getInterviewController,
  getUserInterviewsController,
} from './interview.controller.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// All routes require authentication
router.use(authMiddleware());

// GET /api/interviews — list user's past interviews
router.get('/', getUserInterviewsController);

// POST /api/interviews/start — begin a new session
router.post('/start', startInterviewController);

// GET /api/interviews/:id — fetch interview + messages
router.get('/:id', getInterviewController);

// POST /api/interviews/:id/reply — submit audio + code, get AI response
router.post('/:id/reply', upload.single('audio'), replyController);

// POST /api/interviews/:id/finish — force end and generate report
router.post('/:id/finish', finishInterviewController);

export default router;
