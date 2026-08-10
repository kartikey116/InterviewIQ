import * as service from './interview.service.js';

const VALID_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];

/** Map a service error onto an HTTP status, defaulting to 500. */
const fail = (res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) console.error(`${label} error:`, error);
  res.status(status).json({ error: error.message });
};

export const startInterviewController = async (req, res) => {
  try {
    const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
    const difficulty = (req.body.difficulty || 'MEDIUM').toUpperCase();

    if (!topic) return res.status(400).json({ error: 'Topic is required' });
    if (topic.length > 120) return res.status(400).json({ error: 'Topic is too long' });
    if (!VALID_DIFFICULTIES.includes(difficulty)) {
      return res.status(400).json({ error: `Difficulty must be one of ${VALID_DIFFICULTIES.join(', ')}` });
    }

    const result = await service.startInterview({ userId: req.user.userId, topic, difficulty });
    res.status(201).json(result);
  } catch (error) {
    fail(res, error, 'startInterview');
  }
};

export const replyController = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Audio recording is required' });

    const result = await service.replyToInterview({
      interviewId: req.params.id,
      userId: req.user.userId,
      audioBuffer: req.file.buffer,
      audioMimeType: req.file.mimetype || 'audio/webm',
      codeSnapshot: req.body.code || null,
    });

    res.json(result);
  } catch (error) {
    fail(res, error, 'reply');
  }
};

/**
 * Fast path: candidate transcript was produced by the browser's Web Speech API.
 * No audio upload — just JSON { transcript, code }.
 */
export const replyTextController = async (req, res) => {
  try {
    const transcript = typeof req.body.transcript === 'string' ? req.body.transcript.trim() : '';
    if (!transcript) return res.status(400).json({ error: 'transcript is required' });

    const result = await service.replyToInterviewText({
      interviewId: req.params.id,
      userId: req.user.userId,
      transcript,
      codeSnapshot: req.body.code || null,
    });

    res.json(result);
  } catch (error) {
    fail(res, error, 'replyText');
  }
};

export const finishInterviewController = async (req, res) => {
  try {
    const interview = await service.finishInterview(req.params.id, req.user.userId);
    res.json(interview);
  } catch (error) {
    fail(res, error, 'finishInterview');
  }
};

export const abandonInterviewController = async (req, res) => {
  try {
    const interview = await service.abandonInterview(req.params.id, req.user.userId);
    res.json(interview);
  } catch (error) {
    fail(res, error, 'abandonInterview');
  }
};

export const getInterviewController = async (req, res) => {
  try {
    const interview = await service.getInterview(req.params.id, req.user.userId);
    res.json(interview);
  } catch (error) {
    fail(res, error, 'getInterview');
  }
};

export const getUserInterviewsController = async (req, res) => {
  try {
    const interviews = await service.getUserInterviews(req.user.userId);
    res.json(interviews);
  } catch (error) {
    fail(res, error, 'getUserInterviews');
  }
};

const VIOLATION_TYPES = [
  'TAB_SWITCH', 'FULLSCREEN_EXIT', 'SCREEN_SHARE_STOPPED', 'MIC_MUTED',
  'CAMERA_DISABLED', 'MULTIPLE_FACES_DETECTED', 'NO_FACE_DETECTED', 'COPY_PASTE_ATTEMPT',
];

export const logProctoringEventController = async (req, res) => {
  try {
    const { type, description } = req.body;
    if (!type) return res.status(400).json({ error: 'Violation type is required' });
    if (!VIOLATION_TYPES.includes(type)) {
      return res.status(400).json({ error: `Invalid violation type. Expected one of: ${VIOLATION_TYPES.join(', ')}` });
    }

    const result = await service.logProctoringEvent({
      interviewId: req.params.id,
      userId: req.user.userId,
      type,
      description,
    });
    res.json(result);
  } catch (error) {
    fail(res, error, 'logProctoringEvent');
  }
};
