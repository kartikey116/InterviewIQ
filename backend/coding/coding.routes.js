import express from 'express';
import authMiddleware from '../middleware/auth.middleware.js';
import {
  generateProblemController,
  evaluateCodeController,
  getFollowUpController,
} from './coding.controller.js';

const router = express.Router();
router.use(authMiddleware());

/**
 * @route   POST /api/coding/problem
 * @desc    Generate a coding problem (Claude AI)
 * @body    { topic: string, difficulty: "EASY"|"MEDIUM"|"HARD", interviewId?: string }
 * @access  Private
 */
router.post('/problem', generateProblemController);

/**
 * @route   POST /api/coding/evaluate
 * @desc    Evaluate submitted code against the problem (Claude AI)
 * @body    { code: string, problem: object, language?: string, interviewId?: string }
 * @access  Private
 */
router.post('/evaluate', evaluateCodeController);

/**
 * @route   POST /api/coding/followup
 * @desc    Generate a human-like follow-up question about the submitted code
 * @body    { code: string, problem: object, previousFeedback?: string }
 * @access  Private
 */
router.post('/followup', getFollowUpController);

export default router;
