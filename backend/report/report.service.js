import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

const notFound = () => Object.assign(new Error('Interview not found'), { status: 404 });
const forbidden = () => Object.assign(new Error('You do not have access to this interview'), { status: 403 });

// Json columns need Prisma.DbNull to distinguish a SQL NULL from a JSON `null`.
const HAS_REPORT = { not: Prisma.DbNull };

/**
 * Get the full report (plus transcript) for one interview.
 */
export async function getReport(interviewId, userId) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: {
      messages: { orderBy: { createdAt: 'asc' } },
      user: { select: { id: true, name: true, email: true } },
    },
  });

  if (!interview) throw notFound();
  if (interview.userId !== userId) throw forbidden();
  if (!interview.finalReport) {
    throw Object.assign(new Error('Report not yet generated. Finish the interview first.'), { status: 422 });
  }

  return {
    reportId: interview.id,
    interviewId: interview.id,
    topic: interview.topic,
    difficulty: interview.difficulty,
    status: interview.status,
    createdAt: interview.createdAt,
    completedAt: interview.updatedAt,
    candidate: interview.user,
    messageCount: interview.messages.length,
    // Exposed under both keys: `finalReport` mirrors the interview payload the
    // arena already renders, `report` keeps the reporting API self-describing.
    finalReport: interview.finalReport,
    report: interview.finalReport,
    transcript: interview.messages.map(m => ({
      role: m.role,
      text: m.text,
      codeSnapshot: m.codeSnapshot,
      timestamp: m.createdAt,
    })),
  };
}

/**
 * List completed report summaries for a user.
 */
export async function getUserReports(userId) {
  const interviews = await prisma.interview.findMany({
    where: { userId, status: 'COMPLETED', finalReport: HAS_REPORT },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true, topic: true, difficulty: true,
      createdAt: true, updatedAt: true, finalReport: true,
      _count: { select: { messages: true } },
    },
  });

  return interviews.map(iv => ({
    reportId: iv.id,
    interviewId: iv.id,
    topic: iv.topic,
    difficulty: iv.difficulty,
    createdAt: iv.createdAt,
    completedAt: iv.updatedAt,
    messageCount: iv._count.messages,
    overallScore: iv.finalReport?.overallScore ?? null,
    recommendation: iv.finalReport?.recommendation ?? null,
    summary: iv.finalReport?.summary ?? null,
  }));
}

/**
 * Re-run the evaluation over an existing transcript.
 */
export async function regenerateReport(interviewId, userId) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!interview) throw notFound();
  if (interview.userId !== userId) throw forbidden();
  if (interview.messages.length < 2) {
    throw Object.assign(new Error('Not enough conversation to evaluate'), { status: 422 });
  }

  // Include proctoring history so a regenerated report keeps its integrity notes.
  const proctoringEvents = await prisma.proctoringEvent.findMany({
    where: { interviewId },
    orderBy: { createdAt: 'asc' },
  });

  const report = await aiService.generateFinalReport(interview.messages, interview.topic, proctoringEvents);

  return prisma.interview.update({
    where: { id: interviewId },
    data: { finalReport: report, status: 'COMPLETED' },
    select: { id: true, topic: true, finalReport: true },
  });
}

/**
 * Aggregate stats across a user's completed interviews.
 */
export async function getReportStats(userId) {
  const completed = await prisma.interview.findMany({
    where: { userId, status: 'COMPLETED', finalReport: HAS_REPORT },
    select: { finalReport: true, topic: true, difficulty: true, createdAt: true },
  });

  if (completed.length === 0) {
    return { total: 0, averageScore: null, bestScore: null, topicBreakdown: {}, recommendations: {} };
  }

  const round1 = n => Math.round(n * 10) / 10;
  const avg = xs => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

  const scores = completed
    .map(i => Number(i.finalReport?.overallScore))
    .filter(Number.isFinite);

  const topicBreakdown = {};
  const recommendations = {};

  for (const iv of completed) {
    const bucket = (topicBreakdown[iv.topic] ||= { count: 0, avgScore: null, scores: [] });
    bucket.count++;
    const score = Number(iv.finalReport?.overallScore);
    if (Number.isFinite(score)) bucket.scores.push(score);

    const rec = iv.finalReport?.recommendation || 'UNKNOWN';
    recommendations[rec] = (recommendations[rec] || 0) + 1;
  }

  for (const bucket of Object.values(topicBreakdown)) {
    bucket.avgScore = avg(bucket.scores);
    delete bucket.scores;
  }

  return {
    total: completed.length,
    averageScore: avg(scores),
    bestScore: scores.length ? Math.max(...scores) : null,
    topicBreakdown,
    recommendations,
  };
}
