import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

/**
 * Create a scheduled interview:
 * 1. Extract text from resume buffer via Gemini
 * 2. Parse profile + detect gaps vs target designation
 * 3. Generate personalised question bank
 * 4. Persist the record
 */
export async function createScheduledInterview({
  userId,
  fileBuffer,
  fileMimeType,
  resumeFileName,
  resumeFileSize,
  yearsOfExperience,
  targetDesignation,
  scheduledAt,
  durationMinutes,
}) {
  // 1. Extract text (file buffer discarded after this)
  const resumeText = await aiService.extractResumeText(fileBuffer, fileMimeType);
  if (!resumeText || resumeText.length < 50) {
    const err = new Error('Could not extract readable text from the resume. Please try a different file.');
    err.status = 422;
    throw err;
  }

  // 2. Parse profile + gap analysis
  const candidateProfile = await aiService.parseResume(resumeText, yearsOfExperience, targetDesignation);

  // 3. Generate question bank
  const questionBank = await aiService.generateQuestionBank(candidateProfile, targetDesignation);

  // 4. Persist
  return prisma.scheduledInterview.create({
    data: {
      userId,
      resumeText,
      resumeFileName,
      resumeFileSize,
      yearsOfExperience,
      targetDesignation,
      candidateProfile,
      questionBank,
      scheduledAt: new Date(scheduledAt),
      durationMinutes,
      status: 'PENDING',
    },
  });
}

/**
 * Clean up expired scheduled interviews and sync statuses with linked interviews.
 */
export async function syncAndCleanScheduledInterviews(userId = null) {
  try {
    const whereUser = userId ? { userId } : {};

    // 1. Sync any ACTIVE / PENDING / READY scheduled interviews whose linked interview is COMPLETED or ABANDONED
    const linkedInterviews = await prisma.scheduledInterview.findMany({
      where: {
        ...whereUser,
        status: { in: ['ACTIVE', 'PENDING', 'READY'] },
        linkedInterviewId: { not: null },
      },
      select: { id: true, linkedInterviewId: true },
    });

    for (const si of linkedInterviews) {
      if (!si.linkedInterviewId) continue;
      const linked = await prisma.interview.findUnique({
        where: { id: si.linkedInterviewId },
        select: { status: true },
      });
      if (linked?.status === 'COMPLETED') {
        await prisma.scheduledInterview.update({
          where: { id: si.id },
          data: { status: 'COMPLETED' },
        });
      } else if (linked?.status === 'ABANDONED') {
        await prisma.scheduledInterview.update({
          where: { id: si.id },
          data: { status: 'CANCELLED' },
        });
      }
    }

    // 2. Expire interviews that are past their scheduled time + duration + buffer (2 hours)
    const activeOrPending = await prisma.scheduledInterview.findMany({
      where: {
        ...whereUser,
        status: { in: ['PENDING', 'READY', 'ACTIVE'] },
      },
      select: { id: true, scheduledAt: true, durationMinutes: true, status: true, linkedInterviewId: true },
    });

    const now = Date.now();
    for (const si of activeOrPending) {
      const expirationThreshold = new Date(si.scheduledAt).getTime() + (si.durationMinutes * 60000) + (2 * 3600000);
      if (now > expirationThreshold) {
        if (si.linkedInterviewId) {
          const linked = await prisma.interview.findUnique({
            where: { id: si.linkedInterviewId },
            select: { status: true },
          });
          if (linked?.status === 'COMPLETED') {
            await prisma.scheduledInterview.update({
              where: { id: si.id },
              data: { status: 'COMPLETED' },
            });
            continue;
          }
        }
        await prisma.scheduledInterview.update({
          where: { id: si.id },
          data: { status: 'CANCELLED' },
        });
      }
    }
  } catch (err) {
    console.error('syncAndCleanScheduledInterviews error:', err.message);
  }
}

/**
 * List all scheduled interviews for a user (newest first).
 */
export async function getScheduledInterviews(userId) {
  await syncAndCleanScheduledInterviews(userId);

  return prisma.scheduledInterview.findMany({
    where: { userId },
    orderBy: { scheduledAt: 'asc' },
    select: {
      id: true,
      resumeFileName: true,
      resumeFileSize: true,
      yearsOfExperience: true,
      targetDesignation: true,
      candidateProfile: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      linkedInterviewId: true,
      createdAt: true,
    },
  });
}

/**
 * Get a single scheduled interview (ownership enforced).
 */
export async function getScheduledInterview(id, userId) {
  return requireOwned(id, userId);
}

/**
 * Cancel a pending scheduled interview.
 */
export async function cancelScheduledInterview(id, userId) {
  const si = await requireOwned(id, userId);
  if (!['PENDING', 'READY'].includes(si.status)) {
    const err = new Error('Only PENDING or READY interviews can be cancelled.');
    err.status = 409;
    throw err;
  }
  return prisma.scheduledInterview.update({
    where: { id },
    data: { status: 'CANCELLED' },
  });
}

/**
 * Activate a scheduled interview — create the linked Interview record and
 * return the opening question so the Arena can start immediately.
 */
export async function activateScheduledInterview(id, userId) {
  const si = await requireOwned(id, userId, true /* includeFullData */);

  if (si.status === 'ACTIVE' && si.linkedInterviewId) {
    // Already activated — return existing interview
    const interview = await prisma.interview.findUnique({
      where: { id: si.linkedInterviewId },
      include: { messages: true },
    });
    return {
      interview,
      interviewId: si.linkedInterviewId,
      scheduledInterview: si,
      audioBase64: null,
      audioMimeType: null,
    };
  }

  if (!['PENDING', 'READY'].includes(si.status)) {
    const err = new Error('This scheduled interview cannot be activated.');
    err.status = 409;
    throw err;
  }

  // Generate the opening question using the resume-aware engine
  const openingQuestion = await getResumeOpeningQuestion(si);

  // Create the linked Interview record
  const interview = await prisma.interview.create({
    data: {
      userId,
      topic: si.targetDesignation,
      difficulty: 'MEDIUM',
      messages: { create: { role: 'AI', text: openingQuestion } },
    },
    include: { messages: true },
  });

  // Link and mark ACTIVE
  await prisma.scheduledInterview.update({
    where: { id },
    data: { status: 'ACTIVE', linkedInterviewId: interview.id },
  });

  return {
    interview,
    question: openingQuestion,
    scheduledInterview: si,
    audioBase64: null,
    audioMimeType: null,
  };
}

/**
 * Mark a scheduled interview as READY (called by the scheduler tick).
 * Returns the userId so the WS registry can push a notification.
 */
export async function markScheduledInterviewReady(id) {
  const updated = await prisma.scheduledInterview.update({
    where: { id },
    data: { status: 'READY' },
    select: { id: true, userId: true, targetDesignation: true },
  });
  return updated;
}

/**
 * Find all PENDING scheduled interviews whose scheduledAt has passed.
 */
export async function findDueInterviews() {
  return prisma.scheduledInterview.findMany({
    where: {
      status: 'PENDING',
      scheduledAt: { lte: new Date() },
    },
    select: { id: true, userId: true, targetDesignation: true },
  });
}

// ── Helpers ─────────────────────────────────────────────────────────────────

async function requireOwned(id, userId, includeFull = false) {
  const si = await prisma.scheduledInterview.findUnique({
    where: { id },
    ...(includeFull ? {} : {
      select: {
        id: true, userId: true, status: true, linkedInterviewId: true,
        resumeFileName: true, resumeFileSize: true, targetDesignation: true,
        scheduledAt: true, durationMinutes: true, candidateProfile: true,
      },
    }),
  });
  if (!si) {
    const err = new Error('Scheduled interview not found');
    err.status = 404;
    throw err;
  }
  if (si.userId !== userId) {
    const err = new Error('You do not have access to this scheduled interview');
    err.status = 403;
    throw err;
  }
  return si;
}

async function getResumeOpeningQuestion(si) {
  const { text } = await aiService.conductResumeInterview({
    history: [],
    latestTranscript: `Please start the interview immediately. Greet the candidate warmly by name if you know it, mention the role they are interviewing for, then ask your first question.`,
    codeSnapshot: null,
    candidateProfile: si.candidateProfile,
    questionBank: si.questionBank,
    targetDesignation: si.targetDesignation,
  });
  return text || `Welcome! Let's begin your interview for the ${si.targetDesignation} role. Tell me about yourself and what draws you to this position.`;
}
