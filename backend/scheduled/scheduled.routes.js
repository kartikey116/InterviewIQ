import express from 'express';
import authMiddleware from '../middleware/auth.middleware.js';
import { resumeUpload } from '../middleware/upload.js';
import * as service from './scheduled.service.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware());

const fail = (res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) console.error(`${label} error:`, error);
  res.status(status).json({ error: error.message });
};

/**
 * POST /api/scheduled
 * Upload resume + scheduling details → create a scheduled interview.
 * Multer parses the multipart form; AI extracts text, parses profile, builds question bank.
 */
router.post('/', resumeUpload.single('resume'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Resume file is required' });
    }

    const yearsOfExperience = parseInt(req.body.yearsOfExperience, 10);
    const targetDesignation = (req.body.targetDesignation || '').trim();
    const scheduledAt = req.body.scheduledAt;
    const durationMinutes = parseInt(req.body.durationMinutes, 10);

    if (!targetDesignation) return res.status(400).json({ error: 'targetDesignation is required' });
    if (!scheduledAt || isNaN(Date.parse(scheduledAt))) return res.status(400).json({ error: 'scheduledAt must be a valid ISO date string' });
    if (isNaN(yearsOfExperience) || yearsOfExperience < 0) return res.status(400).json({ error: 'yearsOfExperience must be a non-negative number' });
    if (![30, 60, 90].includes(durationMinutes)) return res.status(400).json({ error: 'durationMinutes must be 30, 60, or 90' });
    if (new Date(scheduledAt) <= new Date()) return res.status(400).json({ error: 'scheduledAt must be in the future' });

    const result = await service.createScheduledInterview({
      userId: req.user.userId,
      fileBuffer: req.file.buffer,
      fileMimeType: req.file.mimetype,
      resumeFileName: req.file.originalname,
      resumeFileSize: req.file.size,
      yearsOfExperience,
      targetDesignation,
      scheduledAt,
      durationMinutes,
    });

    res.status(201).json(result);
  } catch (error) {
    // Multer file-type rejection
    if (error.message?.includes('Unsupported file type')) {
      return res.status(400).json({ error: error.message });
    }
    fail(res, error, 'createScheduledInterview');
  }
});

/**
 * GET /api/scheduled
 * List the current user's scheduled interviews.
 */
router.get('/', async (req, res) => {
  try {
    const results = await service.getScheduledInterviews(req.user.userId);
    res.json(results);
  } catch (error) {
    fail(res, error, 'getScheduledInterviews');
  }
});

/**
 * GET /api/scheduled/:id
 * Get one scheduled interview (ownership enforced).
 */
router.get('/:id', async (req, res) => {
  try {
    const si = await service.getScheduledInterview(req.params.id, req.user.userId);
    res.json(si);
  } catch (error) {
    fail(res, error, 'getScheduledInterview');
  }
});

/**
 * DELETE /api/scheduled/:id
 * Cancel a PENDING or READY scheduled interview.
 */
router.delete('/:id', async (req, res) => {
  try {
    const si = await service.cancelScheduledInterview(req.params.id, req.user.userId);
    res.json(si);
  } catch (error) {
    fail(res, error, 'cancelScheduledInterview');
  }
});

/**
 * POST /api/scheduled/:id/activate
 * User clicks "Join" — creates the linked Interview record and returns the
 * opening question so the Arena can start immediately.
 */
router.post('/:id/activate', async (req, res) => {
  try {
    const result = await service.activateScheduledInterview(req.params.id, req.user.userId);
    res.status(201).json(result);
  } catch (error) {
    fail(res, error, 'activateScheduledInterview');
  }
});

export default router;
