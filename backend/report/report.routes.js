import express from 'express';
import authMiddleware from '../middleware/auth.middleware.js';
import {
  getReportController,
  getUserReportsController,
  regenerateReportController,
  getReportStatsController,
} from './report.controller.js';

const router = express.Router();
router.use(authMiddleware());

/**
 * @route   GET /api/reports
 * @desc    List all completed report summaries for the authenticated user
 * @access  Private
 */
router.get('/', getUserReportsController);

/**
 * @route   GET /api/reports/stats
 * @desc    Aggregated statistics (avg score, topic breakdown, recommendations)
 * @access  Private
 */
router.get('/stats', getReportStatsController);

/**
 * @route   GET /api/reports/:interviewId
 * @desc    Full report with transcript for a specific interview
 * @access  Private
 */
router.get('/:interviewId', getReportController);

/**
 * @route   POST /api/reports/:interviewId/regenerate
 * @desc    Re-run AI evaluation on the existing transcript
 * @access  Private
 */
router.post('/:interviewId/regenerate', regenerateReportController);

export default router;
