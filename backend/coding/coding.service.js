import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '../config/prisma.js';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Generate a coding problem based on topic and difficulty using Claude
 */
export async function generateCodingProblem({ topic, difficulty, interviewId }) {
  const difficultyMap = {
    EASY:   'simple, beginner-friendly (e.g. reversing a string, FizzBuzz, sum of array)',
    MEDIUM: 'intermediate (e.g. two-sum, valid parentheses, binary search, linked list operations)',
    HARD:   'advanced (e.g. LRU Cache, merge k sorted lists, word search, trapping rainwater)',
  };

  const prompt = `You are a FAANG technical interviewer. Generate ONE ${difficulty} coding problem related to: "${topic}".

Respond ONLY as valid JSON in this exact format:
{
  "title": "Problem title",
  "description": "Clear problem description (2–4 sentences)",
  "examples": [
    { "input": "example input", "output": "expected output", "explanation": "brief explanation" }
  ],
  "constraints": ["constraint 1", "constraint 2"],
  "hints": ["subtle hint if stuck"],
  "expectedComplexity": { "time": "O(?)", "space": "O(?)" },
  "starterCode": "// JavaScript starter code\\nfunction solution() {\\n  // your code here\\n}"
}

Difficulty level: ${difficultyMap[difficulty] || difficultyMap.MEDIUM}. 
Do NOT include the solution. Only generate a single problem.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 800,
    messages: [{ role: 'user', content: prompt }],
  });

  const raw = response.content[0].text.trim();

  // Extract JSON (handle possible markdown code block)
  const jsonMatch = raw.match(/```json\n?([\s\S]*?)\n?```/) || raw.match(/(\{[\s\S]*\})/);
  const problem = JSON.parse(jsonMatch ? jsonMatch[1] : raw);

  // If linked to an interview session, save the problem as a message
  if (interviewId) {
    const problemText = `**Coding Problem: ${problem.title}**\n\n${problem.description}`;
    await prisma.interviewMessage.create({
      data: {
        interviewId,
        role: 'AI',
        text: problemText,
        codeSnapshot: problem.starterCode,
      },
    });
  }

  return problem;
}

/**
 * Evaluate submitted code using Claude (correctness, complexity, code quality)
 */
export async function evaluateCode({ code, problem, language = 'JavaScript', interviewId }) {
  if (!code || !code.trim()) throw new Error('Code cannot be empty');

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
  "improvedSolution": "a cleaner version or hint towards optimization (DO NOT give full solution if they were close)",
  "feedback": "2-3 sentence human-like feedback as an interviewer would say it"
}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1000,
    messages: [{ role: 'user', content: prompt }],
  });

  const raw = response.content[0].text.trim();
  const jsonMatch = raw.match(/```json\n?([\s\S]*?)\n?```/) || raw.match(/(\{[\s\S]*\})/);
  const evaluation = JSON.parse(jsonMatch ? jsonMatch[1] : raw);

  // Save evaluation to interview messages if linked
  if (interviewId) {
    const evalText = `Code Evaluation:\n${evaluation.feedback}\n\nScore: ${evaluation.score}/10 | Correctness: ${evaluation.isCorrect ? '✅' : '❌'} | Time: ${evaluation.timeComplexity} | Space: ${evaluation.spaceComplexity}`;
    await prisma.interviewMessage.create({
      data: {
        interviewId,
        role: 'AI',
        text: evalText,
        codeSnapshot: code,
      },
    });
  }

  return evaluation;
}

/**
 * Get a follow-up question specifically about the candidate's code
 */
export async function getCodeFollowUp({ code, problem, previousFeedback }) {
  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 200,
    messages: [
      {
        role: 'user',
        content: `You are a FAANG interviewer. The candidate just submitted code for: "${problem.title}".
        
Their code:
\`\`\`
${code}
\`\`\`

Previous feedback: ${previousFeedback}

Ask ONE concise follow-up question (max 2 sentences) — like "What is the time complexity of your solution?" or "How would you handle this edge case: [specific case]?" or "Can you optimize the space complexity?". 
Respond with ONLY the question, no preamble.`,
      },
    ],
  });

  return response.content[0].text.trim();
}
