import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

/** Shape a speech result into the fields the client expects. */
function audioFields(speech) {
  return speech
    ? { audioBase64: speech.audioBase64, audioMimeType: speech.mimeType }
    : { audioBase64: null, audioMimeType: null };
}

/** Load an interview and assert the caller owns it. */
async function requireOwnedInterview(interviewId, userId, include = undefined) {
  const interview = await prisma.interview.findUnique({ where: { id: interviewId }, include });
  if (!interview) {
    const err = new Error('Interview not found');
    err.status = 404;
    throw err;
  }
  if (interview.userId !== userId) {
    const err = new Error('You do not have access to this interview');
    err.status = 403;
    throw err;
  }
  return interview;
}

/**
 * Start a new interview session.
 */
export async function startInterview({ userId, topic, difficulty = 'MEDIUM' }) {
  const openingQuestion = await getOpeningQuestion(topic, difficulty);
  const speech = await aiService.generateSpeech(openingQuestion);

  const interview = await prisma.interview.create({
    data: {
      userId,
      topic,
      difficulty,
      messages: { create: { role: 'AI', text: openingQuestion } },
    },
    include: { messages: true },
  });

  return { interview, question: openingQuestion, ...audioFields(speech) };
}

/**
 * Process a candidate reply (audio recording + optional code snapshot).
 */
export async function replyToInterview({ interviewId, userId, audioBuffer, audioMimeType, codeSnapshot }) {
  const interview = await requireOwnedInterview(interviewId, userId, {
    messages: { orderBy: { createdAt: 'asc' } },
  });

  if (interview.status !== 'ONGOING') {
    const err = new Error('This interview is already completed');
    err.status = 409;
    throw err;
  }

  // 1. Transcribe candidate audio
  const transcript = await aiService.transcribeAudio(audioBuffer, audioMimeType);

  // 2. Persist the candidate's turn
  await prisma.interviewMessage.create({
    data: {
      interviewId,
      role: 'CANDIDATE',
      text: transcript || '(no audible answer)',
      codeSnapshot: codeSnapshot || null,
    },
  });

  // 3. Replay history for the model (messages loaded before this turn was added)
  const history = interview.messages.map(msg => ({
    role: msg.role === 'AI' ? 'assistant' : 'user',
    content: msg.text + (msg.codeSnapshot ? `\n[Code]:\n${msg.codeSnapshot}` : ''),
  }));

  // 4. Ask the interviewer what to do next
  const { action, text } = await aiService.conductInterview({
    history,
    latestTranscript: transcript,
    codeSnapshot,
    topic: interview.topic,
    difficulty: interview.difficulty,
  });

  if (action === 'end') {
    const report = await finalise(interviewId, interview.topic);
    return { action: 'end', transcript, report };
  }

  // 5. Persist and voice the follow-up
  await prisma.interviewMessage.create({ data: { interviewId, role: 'AI', text } });
  const speech = await aiService.generateSpeech(text);

  return { action: 'continue', transcript, aiText: text, ...audioFields(speech) };
}

/**
 * Force-finish an interview and generate its report.
 */
export async function finishInterview(interviewId, userId) {
  const interview = await requireOwnedInterview(interviewId, userId);

  if (interview.status === 'COMPLETED' && interview.finalReport) {
    return prisma.interview.findUnique({ where: { id: interviewId }, include: { messages: true } });
  }

  await finalise(interviewId, interview.topic);
  return prisma.interview.findUnique({ where: { id: interviewId }, include: { messages: true } });
}

/**
 * Append an AI-authored message (used by the coding round) to the transcript.
 */
export async function addAiMessage({ interviewId, userId, text, codeSnapshot = null }) {
  await requireOwnedInterview(interviewId, userId);
  return prisma.interviewMessage.create({
    data: { interviewId, role: 'AI', text, codeSnapshot },
  });
}

/**
 * List a user's interviews (newest first).
 */
export async function getUserInterviews(userId) {
  return prisma.interview.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, topic: true, difficulty: true, status: true, createdAt: true,
      finalReport: true,
      _count: { select: { messages: true } },
    },
  });
}

/**
 * Get a single interview with its full transcript.
 */
export async function getInterview(interviewId, userId) {
  return requireOwnedInterview(interviewId, userId, {
    messages: { orderBy: { createdAt: 'asc' } },
  });
}

/**
 * Abandon an ongoing interview without generating a report.
 */
export async function abandonInterview(interviewId, userId) {
  const interview = await requireOwnedInterview(interviewId, userId);
  if (interview.status !== 'ONGOING') return interview;
  return prisma.interview.update({
    where: { id: interviewId },
    data: { status: 'ABANDONED' },
  });
}

/**
 * Log a proctoring violation and terminate if the strike limit is reached.
 */
export async function logProctoringEvent({ interviewId, userId, type, description }) {
  const interview = await requireOwnedInterview(interviewId, userId);
  
  if (interview.status !== 'ONGOING') return { event: null, terminated: false };

  const event = await prisma.proctoringEvent.create({
    data: { interviewId, type, description },
  });

  const count = await prisma.proctoringEvent.count({ where: { interviewId } });
  
  if (count >= 3) {
    await finalise(interviewId, interview.topic);
    return { event, terminated: true };
  }
  
  return { event, terminated: false };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Generate the report and close the interview. Always leaves it COMPLETED. */
async function finalise(interviewId, topic) {
  const messages = await prisma.interviewMessage.findMany({
    where: { interviewId },
    orderBy: { createdAt: 'asc' },
  });

  const proctoringEvents = await prisma.proctoringEvent.findMany({
    where: { interviewId },
    orderBy: { createdAt: 'asc' },
  });

  const report = await aiService.generateFinalReport(messages, topic, proctoringEvents);

  await prisma.interview.update({
    where: { id: interviewId },
    data: { status: 'COMPLETED', finalReport: report },
  });

  return report;
}

async function getOpeningQuestion(topic, difficulty) {
  const { text } = await aiService.conductInterview({
    history: [],
    latestTranscript: `Please start the interview immediately with your first question on the topic: ${topic}. Greet the candidate in one short sentence, then ask the question.`,
    codeSnapshot: null,
    topic,
    difficulty,
  });
  // The model should never end an interview on turn one, but guard anyway.
  return text || `Let's get started. Tell me what you know about ${topic}.`;
}
