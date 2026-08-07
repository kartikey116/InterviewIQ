import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

/**
 * Get the final report for a specific interview
 */
export async function getReport(interviewId, userId) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: {
      messages: { orderBy: { createdAt: 'asc' } },
      user: { select: { id: true, name: true, email: true } },
    },
  });

  if (!interview) throw new Error('Interview not found');
  if (interview.userId !== userId) throw new Error('Unauthorized');
  if (interview.status !== 'COMPLETED') throw new Error('Report not yet generated. Finish the interview first.');

  return {
    reportId: interview.id,
    topic: interview.topic,
    difficulty: interview.difficulty,
    createdAt: interview.createdAt,
    completedAt: interview.updatedAt,
    candidate: interview.user,
    messageCount: interview.messages.length,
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
 * Get all reports for a user (summary only)
 */
export async function getUserReports(userId) {
  const interviews = await prisma.interview.findMany({
    where: { userId, status: 'COMPLETED', finalReport: { not: null } },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      topic: true,
      difficulty: true,
      createdAt: true,
      updatedAt: true,
      finalReport: true,
      _count: { select: { messages: true } },
    },
  });

  return interviews.map(iv => ({
    reportId: iv.id,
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
 * Regenerate a report if user wants a fresh evaluation
 */
export async function regenerateReport(interviewId, userId) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!interview) throw new Error('Interview not found');
  if (interview.userId !== userId) throw new Error('Unauthorized');
  if (interview.messages.length < 2) throw new Error('Not enough conversation to evaluate');

  const report = await aiService.generateFinalReport(interview.messages, interview.topic);

  const updated = await prisma.interview.update({
    where: { id: interviewId },
    data: { finalReport: report, status: 'COMPLETED' },
    select: { id: true, topic: true, finalReport: true },
  });

  return updated;
}

/**
 * Get aggregated statistics across all user reports
 */
export async function getReportStats(userId) {
  const completed = await prisma.interview.findMany({
    where: { userId, status: 'COMPLETED', finalReport: { not: null } },
    select: { finalReport: true, topic: true, difficulty: true, createdAt: true },
  });

  if (completed.length === 0) {
    return { total: 0, averageScore: null, topicBreakdown: {}, recommendations: {} };
  }

  const scores = completed
    .map(i => i.finalReport?.overallScore)
    .filter(Boolean);

  const averageScore = scores.length
    ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
    : null;

  const topicBreakdown = {};
  const recommendations = {};

  for (const iv of completed) {
    // Topic breakdown
    if (!topicBreakdown[iv.topic]) topicBreakdown[iv.topic] = { count: 0, avgScore: 0, scores: [] };
    if (iv.finalReport?.overallScore) topicBreakdown[iv.topic].scores.push(iv.finalReport.overallScore);
    topicBreakdown[iv.topic].count++;

    // Recommendation distribution
    const rec = iv.finalReport?.recommendation || 'UNKNOWN';
    recommendations[rec] = (recommendations[rec] || 0) + 1;
  }

  // Compute per-topic averages
  for (const topic of Object.keys(topicBreakdown)) {
    const s = topicBreakdown[topic].scores;
    topicBreakdown[topic].avgScore = s.length
      ? Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10
      : null;
    delete topicBreakdown[topic].scores;
  }

  return {
    total: completed.length,
    averageScore,
    topicBreakdown,
    recommendations,
  };
}
