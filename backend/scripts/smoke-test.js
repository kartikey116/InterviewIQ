/**
 * End-to-end smoke test against a running API.
 *
 *   node scripts/smoke-test.js
 *
 * Registers a throwaway user, runs a full interview turn (using Gemini TTS to
 * synthesize the candidate's spoken answer), finishes the session, and reads
 * the report back. Cleans up the test user on the way out.
 */
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const BASE = process.env.SMOKE_BASE_URL || 'http://localhost:5000/api';
const email = `smoke-${Date.now()}@interviewiq.test`;
const password = 'SmokeTest1234';

let pass = 0;
let fail = 0;

const ok = (label, extra = '') => { pass++; console.log(`  PASS  ${label}${extra ? ` — ${extra}` : ''}`); };
const bad = (label, extra = '') => { fail++; console.log(`  FAIL  ${label}${extra ? ` — ${extra}` : ''}`); };

function check(label, condition, extra = '') {
  condition ? ok(label, extra) : bad(label, extra);
  return condition;
}

async function call(method, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  // Retry once on a dropped keep-alive socket — a reused idle connection can
  // race the server's close and surface as ECONNRESET.
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${BASE}${url}`, {
        method,
        headers: { ...headers, Connection: 'close' },
        body: form || (body ? JSON.stringify(body) : undefined),
      });

      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data };
    } catch (err) {
      const resettable = /ECONNRESET|socket hang up|fetch failed/i.test(String(err?.cause?.code || err?.message));
      if (!resettable || attempt >= 2) throw err;
      await new Promise(r => setTimeout(r, 750));
    }
  }
}

/** Produce a spoken WAV of `text` so we have realistic candidate audio. */
async function speak(text) {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const r = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL_TTS || 'gemini-3.1-flash-tts-preview',
    contents: text,
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
    },
  });
  const part = (r.candidates?.[0]?.content?.parts || []).find(p => p.inlineData);
  if (!part) throw new Error('TTS returned no audio');

  const pcm = Buffer.from(part.inlineData.data, 'base64');
  const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType)?.[1] || 24000);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const isWav = b64 => b64 && Buffer.from(b64, 'base64').subarray(0, 4).toString() === 'RIFF';

async function main() {
  console.log(`\nInterviewIQ smoke test -> ${BASE}\n`);

  console.log('health');
  const health = await call('GET', '/health');
  if (!check('GET /health', health.status === 200)) {
    console.log('\nServer is not reachable. Start it with `npm run dev` first.\n');
    process.exit(1);
  }

  console.log('\nauth');
  const reg = await call('POST', '/auth/register', { body: { name: 'Smoke Tester', email, password } });
  check('POST /auth/register', reg.status === 201 && !!reg.data.token);
  check('register returns user + token', !!reg.data.user?.id && !!reg.data.token);

  const weak = await call('POST', '/auth/register', { body: { name: 'x', email: `w${Date.now()}@t.test`, password: 'short' } });
  check('short password rejected', weak.status === 400, weak.data.error);

  const dupe = await call('POST', '/auth/register', { body: { name: 'Dupe', email, password } });
  check('duplicate email rejected', dupe.status === 400, dupe.data.error);

  const login = await call('POST', '/auth/login', { body: { email, password } });
  check('POST /auth/login', login.status === 200 && !!login.data.token);

  const wrongPw = await call('POST', '/auth/login', { body: { email, password: 'WrongPassword1' } });
  check('wrong password rejected with 401', wrongPw.status === 401, wrongPw.data.error);

  const token = login.data.token;
  const me = await call('GET', '/auth/me', { token });
  check('GET /auth/me', me.status === 200 && me.data.email === email);

  const noAuth = await call('GET', '/interviews');
  check('unauthenticated request rejected', noAuth.status === 401);

  console.log('\ninterview');
  const start = await call('POST', '/interviews/start', {
    token,
    body: { topic: 'Data Structures & Algorithms', difficulty: 'EASY' },
  });
  if (!check('POST /interviews/start', start.status === 201, start.data.error || '')) {
    console.log('\nCannot continue without an interview.\n');
    return summary();
  }
  const interviewId = start.data.interview.id;
  check('opening question generated', !!start.data.question, `"${String(start.data.question).slice(0, 70)}..."`);
  check('opening audio is playable WAV', isWav(start.data.audioBase64), `mime=${start.data.audioMimeType}`);

  const badDiff = await call('POST', '/interviews/start', { token, body: { topic: 'X', difficulty: 'IMPOSSIBLE' } });
  check('invalid difficulty rejected', badDiff.status === 400);

  const noTopic = await call('POST', '/interviews/start', { token, body: {} });
  check('missing topic rejected', noTopic.status === 400);

  console.log('\nreply (synthesizing candidate audio)');
  const wav = await speak('A hash map gives me constant time lookups on average, because the key is hashed to a bucket index. The tradeoff is extra memory and worst case linear time when many keys collide.');
  const form = new FormData();
  form.append('audio', new Blob([wav], { type: 'audio/wav' }), 'answer.wav');
  form.append('code', 'function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const need = target - nums[i];\n    if (seen.has(need)) return [seen.get(need), i];\n    seen.set(nums[i], i);\n  }\n  return [];\n}');

  const reply = await call('POST', `/interviews/${interviewId}/reply`, { token, form });
  check('POST /interviews/:id/reply', reply.status === 200, reply.data.error || '');
  check('candidate audio transcribed', !!reply.data.transcript, `"${String(reply.data.transcript).slice(0, 70)}..."`);
  if (reply.data.action === 'continue') {
    check('follow-up question returned', !!reply.data.aiText, `"${String(reply.data.aiText).slice(0, 70)}..."`);
    check('follow-up audio is playable WAV', isWav(reply.data.audioBase64), `mime=${reply.data.audioMimeType}`);
  } else {
    check('interview ended with a report', !!reply.data.report?.overallScore);
  }

  console.log('\nownership isolation');
  const other = await call('POST', '/auth/register', {
    body: { name: 'Intruder', email: `intruder-${Date.now()}@interviewiq.test`, password: 'Intruder1234' },
  });
  const otherToken = other.data.token;
  const peek = await call('GET', `/interviews/${interviewId}`, { token: otherToken });
  check("other user cannot read someone else's interview", peek.status === 403, `got ${peek.status}`);
  const hijack = await call('POST', `/interviews/${interviewId}/finish`, { token: otherToken });
  check("other user cannot finish someone else's interview", hijack.status === 403, `got ${hijack.status}`);
  const reportPeek = await call('GET', `/reports/${interviewId}`, { token: otherToken });
  check("other user cannot read someone else's report", reportPeek.status === 403, `got ${reportPeek.status}`);
  const missing = await call('GET', '/interviews/00000000-0000-0000-0000-000000000000', { token });
  check('unknown interview id returns 404', missing.status === 404, `got ${missing.status}`);

  console.log('\ncoding round');
  const problem = await call('POST', '/coding/problem', {
    token,
    body: { topic: 'Arrays', difficulty: 'EASY', interviewId },
  });
  check('POST /coding/problem', problem.status === 201, problem.data.error || '');
  check('problem has title + starter code', !!problem.data?.title && !!problem.data?.starterCode, problem.data?.title);

  if (problem.status === 201) {
    const evaluation = await call('POST', '/coding/evaluate', {
      token,
      body: {
        code: 'function sum(a) { return a.reduce((x, y) => x + y, 0); }',
        problem: problem.data,
        language: 'JavaScript',
        interviewId,
      },
    });
    check('POST /coding/evaluate', evaluation.status === 200, evaluation.data.error || '');
    check('evaluation is scored 1-10', evaluation.data?.score >= 1 && evaluation.data?.score <= 10, `score=${evaluation.data?.score}`);

    const followup = await call('POST', '/coding/followup', {
      token,
      body: { code: 'function sum(a){return a.reduce((x,y)=>x+y,0);}', problem: problem.data, previousFeedback: 'Looks good', interviewId },
    });
    check('POST /coding/followup', followup.status === 200, followup.data.error || '');
    check('follow-up question + audio returned', !!followup.data?.question && isWav(followup.data?.audioBase64), `"${String(followup.data?.question).slice(0, 60)}..."`);

    const emptyCode = await call('POST', '/coding/evaluate', { token, body: { code: '   ', problem: problem.data } });
    check('empty code rejected', emptyCode.status === 400, emptyCode.data.error);
  }

  console.log('\nfinish + report');
  const pending = await call('GET', `/reports/${interviewId}`, { token });
  const alreadyDone = pending.status === 200;
  check('report gated until interview is finished', alreadyDone || pending.status === 422, `got ${pending.status}`);

  const finish = await call('POST', `/interviews/${interviewId}/finish`, { token });
  check('POST /interviews/:id/finish', finish.status === 200, finish.data.error || '');
  check('interview marked COMPLETED', finish.data?.status === 'COMPLETED', finish.data?.status);

  const report = await call('GET', `/reports/${interviewId}`, { token });
  check('GET /reports/:id', report.status === 200, report.data.error || '');
  const r = report.data?.finalReport;
  check('report shape matches the UI contract',
    !!r && typeof r.overallScore === 'number' && !!r.recommendation && Array.isArray(r.strengths)
      && !!r.codeQuality?.score && !!r.communicationQuality?.score && !!r.problemSolving?.score && !!r.summary,
    r ? `score=${r.overallScore}, rec=${r.recommendation}` : 'missing finalReport');
  check('transcript included', Array.isArray(report.data?.transcript) && report.data.transcript.length > 0,
    `${report.data?.transcript?.length} messages`);

  const list = await call('GET', '/interviews', { token });
  check('GET /interviews lists the session', list.status === 200 && list.data.some(i => i.id === interviewId));

  const reports = await call('GET', '/reports', { token });
  check('GET /reports lists the report', reports.status === 200 && reports.data.some(x => x.reportId === interviewId));

  const stats = await call('GET', '/reports/stats', { token });
  check('GET /reports/stats', stats.status === 200 && stats.data.total >= 1, `total=${stats.data?.total}, avg=${stats.data?.averageScore}`);

  const replyAfterEnd = await call('POST', `/interviews/${interviewId}/reply`, {
    token,
    form: (() => { const f = new FormData(); f.append('audio', new Blob([wav], { type: 'audio/wav' }), 'a.wav'); return f; })(),
  });
  check('replying to a completed interview is rejected', replyAfterEnd.status === 409, `got ${replyAfterEnd.status}`);

  await cleanup();
  return summary();
}

async function cleanup() {
  try {
    const { prisma } = await import('../config/prisma.js');
    const deleted = await prisma.user.deleteMany({ where: { email: { contains: '@interviewiq.test' } } });
    console.log(`\ncleanup: removed ${deleted.count} test user(s)`);
    await prisma.$disconnect();
  } catch (err) {
    console.log('\ncleanup skipped:', err.message);
  }
}

function summary() {
  console.log(`\n${'='.repeat(46)}`);
  console.log(`  ${pass} passed, ${fail} failed`);
  console.log(`${'='.repeat(46)}\n`);
  process.exit(fail ? 1 : 0);
}

main().catch(async err => {
  console.error('\nSmoke test crashed:', err);
  await cleanup();
  process.exit(1);
});
