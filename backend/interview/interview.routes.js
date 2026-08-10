import express from 'express';
import multer from 'multer';
import authMiddleware from '../middleware/auth.middleware.js';
import {
  startInterviewController,
  replyController,
  replyTextController,
  finishInterviewController,
  abandonInterviewController,
  getInterviewController,
  getUserInterviewsController,
  logProctoringEventController,
} from './interview.controller.js';

const router = express.Router();

// Recordings are capped at 2 minutes client-side; 25MB is a generous ceiling
// that still stops an unbounded upload from exhausting server memory.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

// All routes require authentication
router.use(authMiddleware());

// GET /api/interviews — list the user's past interviews
router.get('/', getUserInterviewsController);

// POST /api/interviews/start — begin a new session
router.post('/start', startInterviewController);

// GET /api/interviews/:id — fetch interview + messages
router.get('/:id', getInterviewController);

// POST /api/interviews/:id/reply — submit audio + code, get the AI response (Firefox/Safari fallback)
router.post('/:id/reply', upload.single('audio'), replyController);

// POST /api/interviews/:id/reply-text — submit pre-transcribed text (Web Speech API fast path)
router.post('/:id/reply-text', replyTextController);

// POST /api/interviews/:id/finish — end the session and generate the report
router.post('/:id/finish', finishInterviewController);

// POST /api/interviews/:id/abandon — quit without generating a report
router.post('/:id/abandon', abandonInterviewController);

// POST /api/interviews/:id/proctoring — log a proctoring violation event
router.post('/:id/proctoring', logProctoringEventController);

export default router;
