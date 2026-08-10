import { prisma } from '../config/prisma.js';
import * as aiService from '../ai/ai.service.js';

const MODEL_REASONING = process.env.GEMINI_MODEL_REASONING || 'gemini-2.5-pro';

/** Verify the caller owns the interview a coding action is being attached to. */
async function assertOwnsInterview(interviewId, userId) {
  if (!interviewId) return;
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    select: { userId: true },
  });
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
}

const DIFFICULTY_HINTS = {
  EASY:   'simple, beginner-friendly (e.g. reversing a string, FizzBuzz, sum of array)',
  MEDIUM: 'intermediate (e.g. two-sum, valid parentheses, binary search, linked list operations)',
  HARD:   'advanced (e.g. LRU Cache, merge k sorted lists, word search, trapping rainwater)',
};

/**
 * Generate a coding problem for the given topic and difficulty.
 */
export async function generateCodingProblem({ topic, difficulty = 'MEDIUM', interviewId, userId, language = 'JavaScript' }) {
  await assertOwnsInterview(interviewId, userId);

  const prompt = `You are a FAANG technical interviewer. Generate ONE ${difficulty} coding problem related to: "${topic}".

Respond ONLY as valid JSON in this exact format:
{
  "title": "Problem title",
  "description": "Clear problem description (2-4 sentences)",
  "examples": [
    { "input": "example input", "output": "expected output", "explanation": "brief explanation" }
  ],
  "constraints": ["constraint 1", "constraint 2"],
  "hints": ["subtle hint if stuck"],
  "expectedComplexity": { "time": "O(?)", "space": "O(?)" },
  "starterCode": "${language} starter code as a single JSON string with \\n for newlines"
}

Difficulty level: ${DIFFICULTY_HINTS[difficulty] || DIFFICULTY_HINTS.MEDIUM}.
Write starterCode in ${language}. Do NOT include the solution. Generate exactly one problem.`;

  const problem = await callJsonModel(prompt, 'Problem generation');
  const normalised = normaliseProblem(problem, language);

  if (interviewId) {
    await prisma.interviewMessage.create({
      data: {
        interviewId,
        role: 'AI',
        text: `Coding Problem: ${normalised.title}\n\n${normalised.description}`,
        codeSnapshot: normalised.starterCode,
      },
    });
  }

  return normalised;
}

/**
 * Evaluate a candidate's code submission.
 */
export async function evaluateCode({ code, problem, language = 'JavaScript', interviewId, userId }) {
  if (!code || !code.trim()) throw badRequest('Code cannot be empty');
  if (!problem?.title) throw badRequest('Problem context is required');
  await assertOwnsInterview(interviewId, userId);

  const prompt = `You are a senior FAANG engineer doing a code review during a technical interview.

## Problem
${problem.title}: ${problem.description}
Expected time complexity: ${problem.expectedComplexity?.time || 'unknown'}
Expected space complexity: ${problem.expectedComplexity?.space || 'unknown'}

## Candidate's ${language} Solution
\`\`\`${language.toLowerCase()}
${code}
\`\`\`

Evaluate this solution thoroughly. Respond ONLY as valid JSON:
{
  "isCorrect": true | false,
  "score": <1-10>,
  "timeComplexity": "O(?)",
  "spaceComplexity": "O(?)",
  "complexityCorrect": true | false,
  "codeQuality": "EXCELLENT" | "GOOD" | "FAIR" | "POOR",
  "strengths": ["what they did well"],
  "issues": ["bugs, inefficiencies, edge cases missed"],
  "edgeCasesMissed": ["specific edge cases not handled"],
  "improvedSolution": "a cleaner version or a hint toward optimization (do NOT give the full solution if they were close)",
  "feedback": "2-3 sentence human-like feedback as an interviewer would say it"
}`;

  const evaluation = normaliseEvaluation(await callJsonModel(prompt, 'Code evaluation'));

  if (interviewId) {
    const evalText = `Code Evaluation: ${evaluation.feedback}\n\nScore: ${evaluation.score}/10 | Correct: ${evaluation.isCorrect ? 'yes' : 'not yet'} | Time: ${evaluation.timeComplexity} | Space: ${evaluation.spaceComplexity}`;
    await prisma.interviewMessage.create({
      data: { interviewId, role: 'AI', text: evalText, codeSnapshot: code },
    });
  }

  return evaluation;
}

/**
 * Ask a spoken follow-up question about the submitted code.
 * Returns the question plus its audio so the arena can voice it.
 */
export async function getCodeFollowUp({ code, problem, previousFeedback = '', interviewId, userId }) {
  if (!code || !code.trim()) throw badRequest('Code is required');
  if (!problem?.title) throw badRequest('Problem context is required');
  await assertOwnsInterview(interviewId, userId);

  const response = await withModel(() => ({
    model: MODEL_REASONING,
    contents: `You are a FAANG interviewer. The candidate just submitted code for: "${problem.title}".

Their code:
\`\`\`
${code}
\`\`\`

Previous feedback: ${previousFeedback}

Ask ONE concise follow-up question (max 2 sentences) — like "What is the time complexity of your solution?" or "How would you handle this edge case: [specific case]?" or "Can you optimize the space complexity?".
This will be read aloud, so use plain spoken words with no markdown or code blocks. Respond with ONLY the question.`,
  }), 'Follow-up question');

  const question = (response.text || '').trim() || 'Can you walk me through the time complexity of your solution?';

  if (interviewId) {
    await prisma.interviewMessage.create({
      data: { interviewId, role: 'AI', text: question, codeSnapshot: null },
    });
  }

  const speech = await aiService.generateSpeech(question);
  return {
    question,
    audioBase64: speech?.audioBase64 || null,
    audioMimeType: speech?.mimeType || null,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/** Run a prompt through the reasoning model and parse its JSON reply. */
async function callJsonModel(prompt, label) {
  const response = await withModel(() => ({
    model: MODEL_REASONING,
    contents: prompt,
    config: { responseMimeType: 'application/json' },
  }), label);

  try {
    return aiService.parseLooseJson(response.text || '');
  } catch {
    const err = new Error(`${label} returned an unreadable response. Please try again.`);
    err.status = 502;
    throw err;
  }
}

/** Lazily resolve the shared Gemini client so env loading order doesn't matter. */
let _ai = null;
async function withModel(buildRequest, label) {
  if (!_ai) {
    const { GoogleGenAI } = await import('@google/genai');
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Add it to backend/.env and restart the server.');
    _ai = new GoogleGenAI({ apiKey });
  }

  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      return await _ai.models.generateContent(buildRequest());
    } catch (err) {
      lastErr = err;
      const retryable = /429|5\d\d|overload|unavailable|timeout|ECONNRESET|fetch failed/i.test(String(err?.message));
      if (!retryable || i === 2) break;
      await new Promise(r => setTimeout(r, 600 * 2 ** i));
    }
  }
  const err = new Error(`${label} failed: ${lastErr?.message || 'unknown error'}`);
  err.status = 502;
  throw err;
}

const STARTER_FALLBACK = {
  JavaScript: 'function solution(input) {\n  // Write your solution here\n}\n',
  Python:     'def solution(input):\n    # Write your solution here\n    pass\n',
  Dart:       'dynamic solution(dynamic input) {\n  // Write your solution here\n}\n',
};

/** Guarantee every field the UI renders is present and the right type. */
function normaliseProblem(p = {}, language) {
  const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []);
  return {
    title: p.title || 'Coding Challenge',
    description: p.description || 'Solve the problem described by your interviewer.',
    examples: Array.isArray(p.examples)
      ? p.examples
          .filter(e => e && typeof e === 'object')
          .map(e => ({
            input: String(e.input ?? ''),
            output: String(e.output ?? ''),
            explanation: e.explanation ? String(e.explanation) : '',
          }))
      : [],
    constraints: list(p.constraints),
    hints: list(p.hints),
    expectedComplexity: {
      time: p.expectedComplexity?.time || 'O(n)',
      space: p.expectedComplexity?.space || 'O(1)',
    },
    starterCode: typeof p.starterCode === 'string' && p.starterCode.trim()
      ? p.starterCode
      : STARTER_FALLBACK[language] || STARTER_FALLBACK.JavaScript,
  };
}

function normaliseEvaluation(e = {}) {
  const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []);
  const n = Number(e.score);
  const QUALITY = ['EXCELLENT', 'GOOD', 'FAIR', 'POOR'];
  return {
    isCorrect: Boolean(e.isCorrect),
    score: Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : 1,
    timeComplexity: e.timeComplexity || 'unknown',
    spaceComplexity: e.spaceComplexity || 'unknown',
    complexityCorrect: Boolean(e.complexityCorrect),
    codeQuality: QUALITY.includes(e.codeQuality) ? e.codeQuality : 'FAIR',
    strengths: list(e.strengths),
    issues: list(e.issues),
    edgeCasesMissed: list(e.edgeCasesMissed),
    improvedSolution: typeof e.improvedSolution === 'string' ? e.improvedSolution : '',
    feedback: e.feedback || 'Thanks for the submission — let us talk through your approach.',
  };
}
