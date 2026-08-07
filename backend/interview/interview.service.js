import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

/**
 * Start a new interview session
 */
export async function startInterview({ userId, topic, difficulty = 'MEDIUM' }) {
  // Generate the opening question from Claude
  const openingQuestion = await getOpeningQuestion(topic, difficulty);

  // Generate audio for the question
  const audioBuffer = await aiService.generateSpeech(openingQuestion);

  // Persist interview and first AI message
  const interview = await prisma.interview.create({
    data: {
      userId,
      topic,
      difficulty,
      messages: {
        create: {
          role: 'AI',
          text: openingQuestion,
        },
      },
    },
    include: { messages: true },
  });

  return {
    interview,
    audioBase64: audioBuffer.toString('base64'),
    question: openingQuestion,
  };
}

/**
 * Process a candidate reply (audio blob + optional code)
 */
export async function replyToInterview({ interviewId, audioBuffer, codeSnapshot }) {
  // Load interview with full message history
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!interview) throw new Error('Interview not found');
  if (interview.status !== 'ONGOING') throw new Error('Interview is already completed');

  // 1. Transcribe candidate audio
  const transcript = await aiService.transcribeAudio(audioBuffer);

  // 2. Persist candidate message
  await prisma.interviewMessage.create({
    data: {
      interviewId,
      role: 'CANDIDATE',
      text: transcript,
      codeSnapshot: codeSnapshot || null,
    },
  });

  // 3. Build Claude-compatible history from DB messages
  const history = interview.messages.map(msg => ({
    role: msg.role === 'AI' ? 'assistant' : 'user',
    content: msg.text + (msg.codeSnapshot ? `\n[Code]: ${msg.codeSnapshot}` : ''),
  }));

  // 4. Ask Claude what to say next
  const { action, text } = await aiService.conductInterview({
    history,
    latestTranscript: transcript,
    codeSnapshot,
    topic: interview.topic,
    difficulty: interview.difficulty,
  });

  if (action === 'end') {
    // Generate final report and close interview
    const allMessages = await prisma.interviewMessage.findMany({
      where: { interviewId },
      orderBy: { createdAt: 'asc' },
    });

    const report = await aiService.generateFinalReport(allMessages, interview.topic);

    await prisma.interview.update({
      where: { id: interviewId },
      data: { status: 'COMPLETED', finalReport: report },
    });

    return { action: 'end', transcript, report };
  }

  // 5. Persist AI follow-up and generate speech
  await prisma.interviewMessage.create({
    data: { interviewId, role: 'AI', text },
  });

  const audioBuffer2 = await aiService.generateSpeech(text);

  return {
    action: 'continue',
    transcript,
    aiText: text,
    audioBase64: audioBuffer2.toString('base64'),
  };
}

/**
 * Force-finish an interview and generate report
 */
export async function finishInterview(interviewId) {
  const messages = await prisma.interviewMessage.findMany({
    where: { interviewId },
    orderBy: { createdAt: 'asc' },
  });

  const interview = await prisma.interview.findUnique({ where: { id: interviewId } });
  if (!interview) throw new Error('Interview not found');

  const report = await aiService.generateFinalReport(messages, interview.topic);

  return prisma.interview.update({
    where: { id: interviewId },
    data: { status: 'COMPLETED', finalReport: report },
    include: { messages: true },
  });
}

/**
 * Get interview history for a user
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
 * Get single interview with messages
 */
export async function getInterview(interviewId) {
  return prisma.interview.findUnique({
    where: { id: interviewId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

async function getOpeningQuestion(topic, difficulty) {
  const { text } = await aiService.conductInterview({
    history: [],
    latestTranscript: `Please start the interview immediately with your first question on the topic: ${topic}.`,
    codeSnapshot: null,
    topic,
    difficulty,
  });
  return text;
}
