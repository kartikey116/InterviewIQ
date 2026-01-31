# InterviewIQ
# 🎤 InterviewIQ – Human-Like AI Interview Platform

> **InterviewIQ** is a voice-based AI interview platform that conducts **adaptive technical interviews**, evaluates both **coding and spoken reasoning**, and provides **transparent, explainable feedback**, simulating a real human interviewer.

---

## 🚀 Why VivaAI?

Traditional interview platforms:
- Ask fixed questions
- Evaluate only final answers
- Provide little or no feedback
- Ignore how candidates think and explain

**VivaAI solves this by making interviews conversational, adaptive, and explainable.**

---

## 🧩 Problem Statement

Technical interviews today face several challenges:

- ❌ Manual interviews don’t scale
- ❌ Inconsistent evaluation between interviewers
- ❌ Coding platforms ignore reasoning & explanation
- ❌ Candidates receive opaque “Rejected” results
- ❌ No learning-oriented feedback

---

## 💡 Solution Overview

VivaAI is a **voice-driven AI interview system** that:

- Conducts interviews like a **human interviewer**
- Dynamically adapts questions based on responses
- Evaluates **both typed code and spoken explanations**
- Asks **human-like follow-up questions**
- Generates **clear, actionable interview feedback**

---

## 🧠 Key Features

### 🎤 Voice-Based Interviews
- AI speaks questions using Text-to-Speech
- Candidate answers by speaking
- Speech is converted to text for analysis
- Natural, conversational experience

---

### 🔁 Dynamic Questioning Engine
- No fixed question list
- Backend analyzes every answer
- Difficulty adapts in real time:
  - Ask follow-ups
  - Increase or decrease difficulty
  - Switch topics
  - Start coding round

---

### 💻 Human-Like Coding Interviews
- AI speaks the coding question
- Code editor opens
- Candidate:
  - Writes code (typed)
  - Explains solution (spoken)

---

### 🧠 Dual Evaluation (Core Innovation)

Both code and explanation are evaluated together:

| Aspect | Evaluated |
|------|----------|
| Code | Correctness, time & space complexity, edge cases |
| Explanation | Clarity, confidence, reasoning |

This mirrors **real human technical interviews**.

---

### ❓ Intelligent Follow-Up Questions
AI asks questions humans usually ask:
- Why did you choose this approach?
- What is the time complexity?
- Can this be optimized?
- What happens in edge cases?

---

### 📊 Transparent Final Report
Instead of just a score, VivaAI provides:
- Strengths
- Weaknesses
- Coding vs reasoning gap
- Improvement suggestions
- Hiring recommendation

---

### 🎓 Two Interview Modes
- **Evaluation Mode** → Hiring-focused
- **Learning Mode** → Skill improvement & guidance

---

## 🏗️ System Architecture (High-Level)

Candidate (Voice + Code)
|
Speech-to-Text (OpenAI Whisper)
|
Interview Orchestrator (Backend)
|
AI Reasoning (Anthropic Claude)
|
Text-to-Speech (OpenAI / ElevenLabs)
|
Final Report + Feedback


---

## 🤖 AI & Technology Stack

### AI Models
| Purpose | Model |
|------|------|
| Speech-to-Text | OpenAI Whisper |
| Text-to-Speech | OpenAI TTS / ElevenLabs |
| Reasoning & Evaluation | Anthropic Claude |
| Code Execution | Docker + Test Runner |

---

### Backend
- Node.js + Express
- Redis (live interview state)
- MongoDB (interview logs)
- PostgreSQL (auth & users)
- Docker (secure code execution)

---

### Frontend
- React / Next.js
- Web Audio API (voice input/output)
- Monaco Editor (coding)

---

## 🔄 Interview Flow

Start Interview
→ AI asks question (voice)
→ Candidate answers (voice)
→ Answer analysis
→ Dynamic follow-up OR Coding round
→ Code submission
→ Spoken explanation
→ Follow-ups
→ Interview ends
→ Final report generated


---

## 🧠 What Makes VivaAI Different?

| Feature | Traditional Platforms | VivaAI |
|------|----------------------|--------|
| Voice interview | ❌ | ✅ |
| Dynamic questioning | ❌ | ✅ |
| Coding + explanation | ❌ | ✅ |
| Human-like follow-ups | ❌ | ✅ |
| Explainable feedback | ❌ | ✅ |
| Learning mode | ❌ | ✅ |

---

## 🧪 MVP Scope (Current)
- Voice-based interview
- Dynamic follow-ups
- One coding problem
- Code + explanation evaluation
- Final report generation

---

## 🚀 Future Enhancements
- Interview replay
- Recruiter dashboard
- Skill heatmaps
- Multi-language support
- Difficulty auto-tuning
- Bias-aware scoring improvements

---

## 🧾 Resume-Ready Description

> Built a voice-based AI interview platform that conducts adaptive technical interviews, evaluates both coding and reasoning, and provides transparent, human-like feedback at scale.

---

## 👨‍💻 Author

**Kartikey**  
CSE | Backend & AI Systems  
Project for learning, research, and portfolio use.

---

## 📄 License
This project is for educational and research purposes.
