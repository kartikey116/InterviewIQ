import * as codingService from './coding.service.js';

const fail = (res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) console.error(`${label} error:`, error);
  res.status(status).json({ error: error.message });
};

/**
 * POST /api/coding/problem
 * Body: { topic, difficulty?, language?, interviewId? }
 */
export const generateProblemController = async (req, res) => {
  try {
    const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
    if (!topic) return res.status(400).json({ error: 'Topic is required' });

    const difficulty = (req.body.difficulty || 'MEDIUM').toUpperCase();
    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      return res.status(400).json({ error: 'Difficulty must be one of EASY, MEDIUM, HARD' });
    }

    const problem = await codingService.generateCodingProblem({
      topic,
      difficulty,
      interviewId: req.body.interviewId || null,
      userId: req.user.userId,
      language: req.body.language || 'JavaScript',
    });
    res.status(201).json(problem);
  } catch (err) {
    fail(res, err, 'generateProblem');
  }
};

/**
 * POST /api/coding/evaluate
 * Body: { code, problem, language?, interviewId? }
 */
export const evaluateCodeController = async (req, res) => {
  try {
    const { code, problem, language, interviewId } = req.body;
    if (!code) return res.status(400).json({ error: 'Code is required' });
    if (!problem) return res.status(400).json({ error: 'Problem context is required' });

    const evaluation = await codingService.evaluateCode({
      code,
      problem,
      language,
      interviewId: interviewId || null,
      userId: req.user.userId,
    });
    res.json(evaluation);
  } catch (err) {
    fail(res, err, 'evaluateCode');
  }
};

/**
 * POST /api/coding/followup
 * Body: { code, problem, previousFeedback?, interviewId? }
 */
export const getFollowUpController = async (req, res) => {
  try {
    const { code, problem, previousFeedback = '', interviewId } = req.body;
    if (!code) return res.status(400).json({ error: 'Code is required' });
    if (!problem) return res.status(400).json({ error: 'Problem context is required' });

    const result = await codingService.getCodeFollowUp({
      code,
      problem,
      previousFeedback,
      interviewId: interviewId || null,
      userId: req.user.userId,
    });
    res.json(result);
  } catch (err) {
    fail(res, err, 'getFollowUp');
  }
};
