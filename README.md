# 🎤 InterviewIQ — Human-Like AI Interview Platform

> A voice-based AI interview platform that conducts **adaptive technical interviews**, evaluates both **written code and spoken reasoning**, and returns **transparent, explainable feedback** — simulating a real human interviewer.

---

## Why InterviewIQ?

Traditional practice platforms ask fixed questions, grade only the final answer, and hand back an opaque verdict. They never ask *why* you chose an approach.

InterviewIQ makes the interview **conversational, adaptive, and explainable**:

- The AI speaks each question aloud; you answer by speaking
- Every answer is analysed before the next question is chosen
- Both your code **and** your explanation are scored
- You get strengths, gaps, and a hiring recommendation you can act on

---

## Features

| | |
|---|---|
| 🎤 **Voice interviews** | Questions are spoken via TTS, your answers are transcribed and analysed |
| 🔁 **Adaptive questioning** | No fixed list — follow-ups, hints, and difficulty adjust to your answers |
| 💻 **Coding round** | Monaco editor with an AI-generated problem, evaluated for correctness, complexity, and edge cases |
| 🧠 **Dual evaluation** | Code quality *and* clarity of reasoning are scored separately |
| 👁️ **Proctoring** | Webcam face detection flags absence, multiple faces, and tab-switching; three strikes ends the session |
| 📊 **Explainable report** | Per-dimension scores, strengths, weaknesses, and next steps |
| 🔐 **Auth** | Email/password plus Google and GitHub OAuth |

---

## Tech Stack

**Frontend** — React 19 (Vite), React Router, Monaco Editor, `face-api.js`, MediaRecorder + Web Audio API, Recharts

**Backend** — Node.js + Express 5, Prisma 7 ORM, PostgreSQL (Neon serverless), JWT + Passport, Multer, Swagger UI

**AI** — Google Gemini fills all three roles:

| Purpose | Default model | Override |
|---|---|---|
| Reasoning & evaluation | `gemini-3.1-pro-preview` | `GEMINI_MODEL_REASONING` |
| Speech-to-text | `gemini-3.1-flash-lite` | `GEMINI_MODEL_TRANSCRIBE` |
| Text-to-speech | `gemini-3.1-flash-tts-preview` | `GEMINI_MODEL_TTS` |

---

## Getting Started

### Prerequisites

- Node.js 20+
- A PostgreSQL database (a free [Neon](https://neon.tech) project works)
- A [Google AI Studio](https://aistudio.google.com/apikey) API key

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env      # then fill in the values below
npx prisma migrate dev    # creates the schema
npm run dev               # http://localhost:5000
```

Required in `backend/.env`:

```ini
DATABASE_URL="postgresql://user:pass@host/db?sslmode=require"
GEMINI_API_KEY="your-key"
JWT_SECRET="a-long-random-string"
CLIENT_URL="http://localhost:5173"
```

OAuth is optional — leave the client IDs blank and those buttons return a clear
"not configured" message instead of failing. To enable it, set
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (and/or the GitHub pair) with the
callback `http://localhost:5000/api/auth/<provider>/callback`.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

Set `VITE_API_URL` in `frontend/.env` if the API isn't on `localhost:5000`.

### 3. Verify

```bash
cd backend
npm run smoke             # 39 checks against a running server
```

---

## Interview Flow

```
Start interview
   → AI speaks the opening question
   → Candidate answers by voice
   → Transcribe → analyse → decide next move
        ├─ Follow-up question
        ├─ Coding challenge (write code, then explain it aloud)
        └─ End interview
   → Final report: scores, strengths, gaps, recommendation
```

The AI ends the session once enough substantive exchanges have happened, and the
candidate can also end it early from the arena.

---

## Project Layout

```
backend/
  ai/          Gemini wrappers: transcription, TTS, interview engine, reports
  auth/        Local + OAuth login, JWT issuing, Passport strategies
  interview/   Session lifecycle, turn handling, proctoring events
  coding/      Problem generation, code evaluation, follow-ups
  report/      Report retrieval and regeneration
  prisma/      Schema and migrations
  scripts/     End-to-end smoke test
frontend/
  src/pages/       Landing, auth, dashboard, arena, report
  src/components/  Navbar, proctoring wrapper, route guard
  src/context/     Auth provider and hook
```

---

## API

Swagger UI is served at `http://localhost:5000/api-docs` while the server runs.

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/auth/register` · `/login` | Local auth, returns a JWT |
| `GET` | `/api/auth/me` | Current profile |
| `GET` | `/api/auth/google` · `/github` | Start OAuth |
| `GET` | `/api/interviews` | List your sessions |
| `POST` | `/api/interviews/start` | Begin a session |
| `POST` | `/api/interviews/:id/reply` | Submit an audio answer (multipart) |
| `POST` | `/api/interviews/:id/finish` · `/abandon` | End a session |
| `POST` | `/api/interviews/:id/proctoring` | Log a violation |
| `POST` | `/api/coding/problem` · `/evaluate` · `/followup` | Coding round |
| `GET` | `/api/reports/:interviewId` | Fetch a report |

All `/api/interviews`, `/api/coding`, and `/api/reports` routes require
`Authorization: Bearer <token>` and enforce per-user ownership.

---

## Roadmap

- Interview replay with synced audio and code
- Recruiter dashboard and candidate comparison
- Skill heatmaps across sessions
- Sandboxed code execution against real test cases
- Multi-language coding support

---

## Resume-Ready Description

> Built a voice-based AI interview platform that conducts adaptive technical
> interviews, evaluates both coding and spoken reasoning, proctors sessions via
> webcam, and generates transparent, explainable feedback at scale.
