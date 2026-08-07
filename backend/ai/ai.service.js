import { GoogleGenAI } from '@google/genai';

// Models are env-overridable so the platform can be re-pointed without a code change.
const MODEL_REASONING  = process.env.GEMINI_MODEL_REASONING  || 'gemini-3.1-pro-preview';
const MODEL_TRANSCRIBE = process.env.GEMINI_MODEL_TRANSCRIBE || 'gemini-3.1-flash-lite';
const MODEL_TTS        = process.env.GEMINI_MODEL_TTS        || 'gemini-3.1-flash-tts-preview';
const TTS_VOICE        = process.env.GEMINI_TTS_VOICE        || 'Aoede';

// Lazily constructed: module evaluation order must not depend on .env being
// parsed before this file is imported.
let _ai = null;
function client() {
  if (!_ai) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Add it to backend/.env and restart the server.');
    _ai = new GoogleGenAI({ apiKey });
  }
  return _ai;
}

const INTERVIEWER_SYSTEM_PROMPT = `You are a world-class senior software engineer from FAANG (Google/Amazon/Meta level), conducting a real technical interview. Your goal is to rigorously but fairly assess the candidate.

RULES:
- Act like a real human interviewer: curious, professional, occasionally pushing back
- Ask ONE question or follow-up at a time. Never dump multiple questions at once.
- Adapt dynamically: if the candidate struggles, give a subtle hint; if they excel, go deeper
- After each answer, do ONE of the following:
  a) Ask a follow-up (e.g., "Why did you choose that approach?", "What's the time complexity?", "What about edge cases?", "Can this be optimized?")
  b) Move to the next problem if the current one is fully explored
  c) End the interview once 5 or more substantive exchanges have occurred
- When evaluating code, analyze correctness, time/space complexity, readability, and edge case handling — even if you cannot run it
- Keep responses concise (2-4 sentences max). This is a voice conversation, so write words that sound natural when spoken aloud.
- Never use markdown, bullet points, code blocks, or emoji: everything you say is read out by a text-to-speech engine.
- When the interview should end, reply with EXACTLY this and nothing else: {"action":"end"}
- Otherwise reply with ONLY your next spoken question/response as plain text`;

/** Wrap raw PCM in a RIFF/WAVE container so browsers can play it. */
function pcmToWav(pcm, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);          // fmt chunk size
  header.writeUInt16LE(1, 20);           // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Pull `rate=NNNNN` out of a mime type like `audio/L16;rate=24000;channels=1`. */
function parseAudioMime(mimeType = '') {
  const rate = /rate=(\d+)/i.exec(mimeType);
  const channels = /channels=(\d+)/i.exec(mimeType);
  return {
    sampleRate: rate ? Number(rate[1]) : 24000,
    channels: channels ? Number(channels[1]) : 1,
    isPcm: /l16|pcm/i.test(mimeType),
  };
}

function stripFences(text = '') {
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
  return (fenced ? fenced[1] : text).trim();
}

/** Parse JSON that may be wrapped in prose or markdown fences. */
function parseLooseJson(text) {
  const cleaned = stripFences(text);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Model did not return valid JSON');
  }
}

/** Retry transient upstream failures (rate limits, 5xx, socket resets). */
async function withRetry(fn, { attempts = 3, label = 'AI request' } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || '');
      const retryable = /429|5\d\d|overload|unavailable|deadline|timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
      if (!retryable || i === attempts - 1) break;
      await new Promise(r => setTimeout(r, 600 * 2 ** i));
    }
  }
  throw new Error(`${label} failed: ${lastErr?.message || 'unknown error'}`);
}

/**
 * Transcribe a candidate audio recording.
 * @param {Buffer} audioBuffer
 * @param {string} mimeType
 * @returns {Promise<string>} transcript ('' when nothing intelligible was said)
 */
export async function transcribeAudio(audioBuffer, mimeType = 'audio/webm') {
  if (!audioBuffer?.length) throw new Error('Empty audio recording');

  const response = await withRetry(() => client().models.generateContent({
    model: MODEL_TRANSCRIBE,
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { data: audioBuffer.toString('base64'), mimeType } },
        { text: 'Transcribe this audio exactly as spoken. Return only the transcription text, with no commentary. If the audio contains no intelligible speech, return exactly: [inaudible]' },
      ],
    }],
  }), { label: 'Transcription' });

  const text = (response.text || '').trim();
  return text === '[inaudible]' ? '' : text;
}

/**
 * Synthesise speech for the interviewer's line.
 * Returns null instead of throwing so a TTS outage degrades to text-only
 * rather than failing the whole interview turn.
 * @returns {Promise<{ audioBase64: string, mimeType: string } | null>}
 */
export async function generateSpeech(text) {
  if (!text?.trim()) return null;

  try {
    const response = await withRetry(() => client().models.generateContent({
      model: MODEL_TTS,
      contents: text,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
      },
    }), { label: 'Speech synthesis', attempts: 2 });

    const parts = response.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find(p => p.inlineData?.mimeType?.startsWith('audio/'));
    if (!audioPart) return null;

    const raw = Buffer.from(audioPart.inlineData.data, 'base64');
    const { sampleRate, channels, isPcm } = parseAudioMime(audioPart.inlineData.mimeType);

    // Gemini TTS returns headerless PCM; browsers need a container.
    if (isPcm) {
      return { audioBase64: pcmToWav(raw, sampleRate, channels).toString('base64'), mimeType: 'audio/wav' };
    }
    return { audioBase64: raw.toString('base64'), mimeType: audioPart.inlineData.mimeType };
  } catch (err) {
    console.error('generateSpeech failed, continuing without audio:', err.message);
    return null;
  }
}

/**
 * Core interview engine — decides the interviewer's next move.
 * @returns {Promise<{ action: 'continue'|'end', text: string|null }>}
 */
export async function conductInterview({ history = [], latestTranscript, codeSnapshot, topic, difficulty }) {
  const spoken = latestTranscript?.trim()
    ? latestTranscript
    : '(The candidate did not say anything intelligible. Gently ask them to repeat their answer.)';

  const userContent = codeSnapshot
    ? `[Candidate's spoken answer]: ${spoken}\n\n[Current code in editor]:\n\`\`\`\n${codeSnapshot}\n\`\`\``
    : spoken;

  // Gemini requires the conversation to open on a `user` turn, so drop any
  // leading assistant messages from the replayed history.
  const formatted = history.map(h => ({
    role: h.role === 'assistant' || h.role === 'model' ? 'model' : 'user',
    parts: [{ text: h.content }],
  }));
  while (formatted.length && formatted[0].role === 'model') formatted.shift();

  const response = await withRetry(() => client().models.generateContent({
    model: MODEL_REASONING,
    contents: [...formatted, { role: 'user', parts: [{ text: userContent }] }],
    config: {
      systemInstruction: `${INTERVIEWER_SYSTEM_PROMPT}\n\nTopic: ${topic}. Difficulty: ${difficulty}.`,
    },
  }), { label: 'Interviewer response' });

  const raw = stripFences(response.text || '');

  // The model signals completion with {"action":"end"} — it sometimes adds a
  // closing sentence around it, so check for the marker rather than exact JSON.
  if (/"action"\s*:\s*"end"/.test(raw)) return { action: 'end', text: null };

  if (!raw) return { action: 'continue', text: 'Sorry, could you repeat that?' };
  return { action: 'continue', text: raw };
}

/**
 * Generate the final structured evaluation report.
 * @param {Array} messages - full InterviewMessage[] history
 * @param {string} topic
 * @param {Array} proctoringEvents
 */
export async function generateFinalReport(messages, topic, proctoringEvents = []) {
  const transcript = messages
    .map(m => `[${m.role}]: ${m.text}${m.codeSnapshot ? `\n[Code]: ${m.codeSnapshot}` : ''}`)
    .join('\n\n');

  const proctoringNote = proctoringEvents.length > 0
    ? `\n\nPROCTORING VIOLATIONS:\nThe candidate triggered the following security violations during the interview:\n${proctoringEvents.map(e => `- ${e.type}: ${e.description || 'No description'}`).join('\n')}\nPlease factor this into your overall score and recommendation if the violations seem like cheating.`
    : '';

  const response = await withRetry(() => client().models.generateContent({
    model: MODEL_REASONING,
    contents: `Topic: ${topic}\n\nFull interview transcript:\n${transcript || '(The candidate did not answer any questions.)'}${proctoringNote}`,
    config: {
      systemInstruction: `You are an expert technical interviewer. Analyze this complete interview transcript and generate a comprehensive evaluation report as valid JSON only. No extra text.

Score honestly: if the transcript is empty or the candidate barely engaged, give low scores and say so plainly in the summary. Return this structure exactly:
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
      responseMimeType: 'application/json',
    },
  }), { label: 'Report generation' });

  const report = parseLooseJson(response.text || '');
  return normaliseReport(report);
}

/** Clamp/shape a model-produced report so the UI can render it unconditionally. */
function normaliseReport(r = {}) {
  const score = v => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : 1;
  };
  const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []);
  const section = (v, fallback) => ({
    score: score(v?.score),
    feedback: typeof v?.feedback === 'string' && v.feedback.trim() ? v.feedback : fallback,
  });
  const RECS = ['STRONG_HIRE', 'HIRE', 'NO_HIRE', 'STRONG_NO_HIRE'];

  return {
    overallScore: score(r.overallScore),
    recommendation: RECS.includes(r.recommendation) ? r.recommendation : 'NO_HIRE',
    strengths: list(r.strengths),
    weaknesses: list(r.weaknesses),
    codeQuality: section(r.codeQuality, 'No code was submitted during this interview.'),
    communicationQuality: section(r.communicationQuality, 'Not enough spoken answers to assess communication.'),
    problemSolving: section(r.problemSolving, 'Not enough discussion to assess problem solving.'),
    improvementTips: list(r.improvementTips),
    summary: typeof r.summary === 'string' && r.summary.trim() ? r.summary : 'This session ended before enough was covered to give a detailed assessment.',
  };
}

export { parseLooseJson };
