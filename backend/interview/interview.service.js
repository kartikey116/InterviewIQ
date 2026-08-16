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
  
  // We no longer generate speech on the server; the browser handles it.
  const speech = null;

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
 * Fast path: process a candidate reply when the transcript is already available
 * from the browser's Web Speech API. Skips the transcribeAudio() call entirely.
 * @param {{ interviewId, userId, transcript, codeSnapshot }} params
 */
export async function replyToInterviewText({ interviewId, userId, transcript, codeSnapshot }) {
  const label = `reply-text[${interviewId}]`;
  console.time(`${label} total`);

  const interview = await requireOwnedInterview(interviewId, userId, {
    messages: { orderBy: { createdAt: 'asc' } },
  });

  if (interview.status !== 'ONGOING') {
    const err = new Error('This interview is already completed');
    err.status = 409;
    throw err;
  }

  // 1. Persist the candidate's turn
  await prisma.interviewMessage.create({
    data: {
      interviewId,
      role: 'CANDIDATE',
      text: transcript || '(no audible answer)',
      codeSnapshot: codeSnapshot || null,
    },
  });

  // 2. Build history for the model
  const history = interview.messages.map(msg => ({
    role: msg.role === 'AI' ? 'assistant' : 'user',
    content: msg.text + (msg.codeSnapshot ? `\n[Code]:\n${msg.codeSnapshot}` : ''),
  }));

  // 3. Ask the interviewer what to do next
  console.time(`${label} conductInterview`);
  const linkedScheduled = await prisma.scheduledInterview.findFirst({
    where: { linkedInterviewId: interviewId },
  });

  let aiResult;
  if (linkedScheduled && linkedScheduled.candidateProfile && linkedScheduled.questionBank) {
    aiResult = await aiService.conductResumeInterview({
      history,
      latestTranscript: transcript,
      codeSnapshot,
      candidateProfile: linkedScheduled.candidateProfile,
      questionBank: linkedScheduled.questionBank,
      targetDesignation: linkedScheduled.targetDesignation,
    });
  } else {
    aiResult = await aiService.conductInterview({
      history,
      latestTranscript: transcript,
      codeSnapshot,
      topic: interview.topic,
      difficulty: interview.difficulty,
    });
  }
  let { action, text } = aiResult;
  console.timeEnd(`${label} conductInterview`);

  // Guard: prevent premature ending if fewer than 6 messages (3 full exchanges) have occurred
  if (action === 'end' && interview.messages.length < 6) {
    action = 'continue';
    text = text || "Let's stay focused on the technical evaluation. Could you elaborate further on how you would approach testing and edge case handling in your implementation?";
  }

  if (action === 'end') {
    console.timeEnd(`${label} total`);
    const report = await finalise(interviewId, interview.topic);
    return { action: 'end', transcript, report };
  }

  // 4. Persist AI message (No longer generating TTS here to save 16s)
  console.time(`${label} persist`);
  await prisma.interviewMessage.create({ data: { interviewId, role: 'AI', text } });
  console.timeEnd(`${label} persist`);
  const speech = null;

  console.timeEnd(`${label} total`);
  return { action: 'continue', transcript, aiText: text, ...audioFields(speech) };
}

/**
 * Process a candidate reply (audio recording + optional code snapshot).
 * Legacy path — used when Web Speech API is unavailable (Firefox/Safari).
 */
export async function replyToInterview({ interviewId, userId, audioBuffer, audioMimeType, codeSnapshot }) {
  const label = `reply[${interviewId}]`;
  console.time(`${label} total`);

  // 1. Fetch interview + transcribe audio IN PARALLEL (they don't depend on each other)
  console.time(`${label} fetch+transcribe`);
  const [interview, transcript] = await Promise.all([
    requireOwnedInterview(interviewId, userId, {
      messages: { orderBy: { createdAt: 'asc' } },
    }),
    aiService.transcribeAudio(audioBuffer, audioMimeType),
  ]);
  console.timeEnd(`${label} fetch+transcribe`);

  if (interview.status !== 'ONGOING') {
    const err = new Error('This interview is already completed');
    err.status = 409;
    throw err;
  }

  // 2. Persist the candidate's turn
  await prisma.interviewMessage.create({
    data: {
      interviewId,
      role: 'CANDIDATE',
      text: transcript || '(no audible answer)',
      codeSnapshot: codeSnapshot || null,
    },
  });

  // 3. Replay history for the model
  const history = interview.messages.map(msg => ({
    role: msg.role === 'AI' ? 'assistant' : 'user',
    content: msg.text + (msg.codeSnapshot ? `\n[Code]:\n${msg.codeSnapshot}` : ''),
  }));

  // 4. Ask the interviewer what to do next
  console.time(`${label} conductInterview`);
  const linkedScheduled = await prisma.scheduledInterview.findFirst({
    where: { linkedInterviewId: interviewId },
  });

  let aiResult;
  if (linkedScheduled && linkedScheduled.candidateProfile && linkedScheduled.questionBank) {
    aiResult = await aiService.conductResumeInterview({
      history,
      latestTranscript: transcript,
      codeSnapshot,
      candidateProfile: linkedScheduled.candidateProfile,
      questionBank: linkedScheduled.questionBank,
      targetDesignation: linkedScheduled.targetDesignation,
    });
  } else {
    aiResult = await aiService.conductInterview({
      history,
      latestTranscript: transcript,
      codeSnapshot,
      topic: interview.topic,
      difficulty: interview.difficulty,
    });
  }
  let { action, text } = aiResult;
  console.timeEnd(`${label} conductInterview`);

  // Guard: prevent premature ending if fewer than 6 messages (3 full exchanges) have occurred
  if (action === 'end' && interview.messages.length < 6) {
    action = 'continue';
    text = text || "Let's stay focused on the technical evaluation. Could you elaborate further on how you would approach testing and edge case handling in your implementation?";
  }

  if (action === 'end') {
    console.timeEnd(`${label} total`);
    const report = await finalise(interviewId, interview.topic);
    return { action: 'end', transcript, report };
  }

  // 5. Persist AI message (No longer generating TTS here to save 16s)
  console.time(`${label} persist`);
  await prisma.interviewMessage.create({ data: { interviewId, role: 'AI', text } });
  console.timeEnd(`${label} persist`);
  const speech = null;

  console.timeEnd(`${label} total`);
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
  
  const updated = await prisma.interview.update({
    where: { id: interviewId },
    data: { status: 'ABANDONED' },
  });

  // Also update any linked scheduled interview
  const linkedScheduled = await prisma.scheduledInterview.findFirst({
    where: { linkedInterviewId: interviewId },
  });
  
  if (linkedScheduled) {
    await prisma.scheduledInterview.update({
      where: { id: linkedScheduled.id },
      data: { status: 'CANCELLED' },
    });
  }

  return updated;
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

  // Also update any linked scheduled interview
  await prisma.scheduledInterview.updateMany({
    where: { linkedInterviewId: interviewId },
    data: { status: 'COMPLETED' },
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
