import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { Readable } from 'stream';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const INTERVIEWER_SYSTEM_PROMPT = `You are a world-class senior software engineer from FAANG (Google/Amazon/Meta level), conducting a real technical interview. Your goal is to rigorously but fairly assess the candidate.

RULES:
- Act like a real human interviewer: curious, professional, occasionally pushing back
- Ask ONE question or follow-up at a time. Never dump multiple questions at once.
- Adapt dynamically: if the candidate struggles, give a subtle hint; if they excel, go deeper
- After each answer, do ONE of the following:
  a) Ask a follow-up (e.g., "Why did you choose that approach?", "What's the time complexity?", "What about edge cases?", "Can this be optimized?")
  b) Move to the next problem if the current one is fully explored
  c) End the interview if 3–5 good exchanges have occurred
- When evaluating code, analyze correctness, time/space complexity, readability, and edge case handling — even if you cannot run it
- Keep responses concise (2–4 sentences max). This is a voice conversation.
- When the interview should end, return ONLY this JSON: {"action":"end"}
- Otherwise return ONLY your next spoken question/response as plain text (no JSON, no markdown)`;

/**
 * Transcribe audio buffer using OpenAI Whisper
 * @param {Buffer} audioBuffer
 * @param {string} mimeType
 */
export async function transcribeAudio(audioBuffer, mimeType = 'audio/webm') {
  const audioStream = Readable.from(audioBuffer);
  audioStream.path = 'audio.webm'; // Whisper needs a filename hint

  const transcription = await openai.audio.transcriptions.create({
    file: audioStream,
    model: 'whisper-1',
    language: 'en',
  });

  return transcription.text;
}

/**
 * Generate spoken audio from text using OpenAI TTS
 * @param {string} text
 * @returns {Buffer} audio buffer (mp3)
 */
export async function generateSpeech(text) {
  const response = await openai.audio.speech.create({
    model: 'tts-1',
    voice: 'onyx', // Deep, professional male voice
    input: text,
    response_format: 'mp3',
  });

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * The core interview engine — sends conversation history + new answer to Claude
 * @param {Array} history - Array of {role: 'user'|'assistant', content: string}
 * @param {string} latestTranscript - What the candidate just said
 * @param {string|null} codeSnapshot - Current code in editor (if any)
 * @param {string} topic - Interview topic
 * @param {string} difficulty - EASY | MEDIUM | HARD
 * @returns {{ action: 'continue'|'end', text: string|null }}
 */
export async function conductInterview({ history, latestTranscript, codeSnapshot, topic, difficulty }) {
  const userContent = codeSnapshot
    ? `[Candidate's spoken answer]: ${latestTranscript}\n\n[Current code in editor]:\n\`\`\`\n${codeSnapshot}\n\`\`\``
    : latestTranscript;

  const messages = [
    ...history,
    { role: 'user', content: userContent },
  ];

  const contextNote = `Topic: ${topic}. Difficulty: ${difficulty}.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 300,
    system: `${INTERVIEWER_SYSTEM_PROMPT}\n\n${contextNote}`,
    messages,
  });

  const raw = response.content[0].text.trim();

  // Check if Claude signaled end of interview
  try {
    const parsed = JSON.parse(raw);
    if (parsed.action === 'end') {
      return { action: 'end', text: null };
    }
  } catch {
    // Not JSON — it's a spoken response
  }

  return { action: 'continue', text: raw };
}

/**
 * Generate the final structured evaluation report
 * @param {Array} messages - Full conversation (InterviewMessage[])
 * @param {string} topic
 */
export async function generateFinalReport(messages, topic) {
  const transcript = messages
    .map(m => `[${m.role}]: ${m.text}${m.codeSnapshot ? `\n[Code]: ${m.codeSnapshot}` : ''}`)
    .join('\n\n');

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1000,
    system: `You are an expert technical interviewer. Analyze this complete interview transcript and generate a comprehensive evaluation report as valid JSON only. No extra text. Return this structure exactly:
{
  "overallScore": <number 1-10>,
  "recommendation": "STRONG_HIRE" | "HIRE" | "NO_HIRE" | "STRONG_NO_HIRE",
  "strengths": [<string>, ...],
  "weaknesses": [<string>, ...],
  "codeQuality": { "score": <1-10>, "feedback": <string> },
  "communicationQuality": { "score": <1-10>, "feedback": <string> },
  "problemSolving": { "score": <1-10>, "feedback": <string> },
  "improvementTips": [<string>, ...],
  "summary": <string 2-3 sentences>
}`,
    messages: [
      {
        role: 'user',
        content: `Topic: ${topic}\n\nFull interview transcript:\n${transcript}`,
      },
    ],
  });

  const raw = response.content[0].text.trim();
  return JSON.parse(raw);
}
