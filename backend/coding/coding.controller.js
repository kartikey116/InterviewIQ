import * as codingService from './coding.service.js';

/**
 * POST /api/coding/problem
 * Generate a new coding problem via Claude
 *
 * Body: { topic, difficulty, interviewId? }
 */
export const generateProblemController = async (req, res) => {
  try {
    const { topic, difficulty = 'MEDIUM', interviewId } = req.body;
    if (!topic) return res.status(400).json({ error: 'Topic is required' });

    const problem = await codingService.generateCodingProblem({ topic, difficulty, interviewId });
    res.status(201).json(problem);
  } catch (err) {
    console.error('generateProblem error:', err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/coding/evaluate
 * Evaluate a candidate's code submission
 *
 * Body: { code, problem, language?, interviewId? }
 */
export const evaluateCodeController = async (req, res) => {
  try {
    const { code, problem, language, interviewId } = req.body;

    if (!code) return res.status(400).json({ error: 'Code is required' });
    if (!problem) return res.status(400).json({ error: 'Problem context is required' });

    const evaluation = await codingService.evaluateCode({ code, problem, language, interviewId });
    res.json(evaluation);
  } catch (err) {
    console.error('evaluateCode error:', err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/coding/followup
 * Get a follow-up question about the candidate's code
 *
 * Body: { code, problem, previousFeedback }
 */
export const getFollowUpController = async (req, res) => {
  try {
    const { code, problem, previousFeedback = '' } = req.body;

    if (!code) return res.status(400).json({ error: 'Code is required' });
    if (!problem) return res.status(400).json({ error: 'Problem context is required' });

    const question = await codingService.getCodeFollowUp({ code, problem, previousFeedback });
    res.json({ question });
  } catch (err) {
    console.error('getFollowUp error:', err);
    res.status(500).json({ error: err.message });
  }
};
