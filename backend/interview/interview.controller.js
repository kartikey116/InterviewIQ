import * as service from './interview.service.js';

export const startInterviewController = async (req, res) => {
  try {
    const { topic, difficulty } = req.body;
    if (!topic) return res.status(400).json({ error: 'Topic is required' });

    const result = await service.startInterview({
      userId: req.user.userId,
      topic,
      difficulty,
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('startInterview error:', error);
    res.status(500).json({ error: error.message });
  }
};

export const replyController = async (req, res) => {
  try {
    const { id: interviewId } = req.params;
    const codeSnapshot = req.body.code || null;

    if (!req.file) return res.status(400).json({ error: 'Audio file required' });

    const result = await service.replyToInterview({
      interviewId,
      audioBuffer: req.file.buffer,
      codeSnapshot,
    });

    res.json(result);
  } catch (error) {
    console.error('reply error:', error);
    res.status(500).json({ error: error.message });
  }
};

export const finishInterviewController = async (req, res) => {
  try {
    const { id: interviewId } = req.params;
    const interview = await service.finishInterview(interviewId);
    res.json(interview);
  } catch (error) {
    console.error('finishInterview error:', error);
    res.status(500).json({ error: error.message });
  }
};

export const getInterviewController = async (req, res) => {
  try {
    const interview = await service.getInterview(req.params.id);
    if (!interview) return res.status(404).json({ error: 'Interview not found' });
    res.json(interview);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const getUserInterviewsController = async (req, res) => {
  try {
    const interviews = await service.getUserInterviews(req.user.userId);
    res.json(interviews);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
