import { Link } from 'react-router-dom';
import { Mic, Brain, Code2, BarChart3, Zap, ChevronRight, CheckCircle } from 'lucide-react';
import Navbar from '../components/Navbar';
import './LandingPage.css';

const features = [
  { icon: Mic, title: 'Voice-Based Interviews', desc: 'Speak your answers naturally. Our AI listens, understands, and responds just like a real interviewer.' },
  { icon: Brain, title: 'Adaptive AI Engine', desc: 'Every answer reshapes the next question. The AI escalates difficulty, asks follow-ups, and digs into your reasoning.' },
  { icon: Code2, title: 'Dual Code + Speech Eval', desc: 'Submit your code AND explain your thinking. We evaluate both — just like a real FAANG interview.' },
  { icon: BarChart3, title: 'Transparent Reports', desc: 'No vague scores. Get Strengths, Weaknesses, and actionable improvement tips after every session.' },
  { icon: Zap, title: 'Instant Feedback', desc: 'Results in seconds. Understand exactly where you excelled and what to focus on before your next interview.' },
];

// const stats = [
//   { value: '10,000+', label: 'Interviews Conducted' },
//   { value: '94%', label: 'Candidate Satisfaction' },
//   { value: '3x', label: 'Faster Prep vs. Traditional' },
// ];

const topics = ['Data Structures', 'System Design', 'Algorithms', 'React & Frontend', 'Node.js', 'SQL & Databases', 'Behavioural', 'Machine Learning'];

export default function LandingPage() {
  return (
    <div className="landing">
      <Navbar />

      {/* Hero */}
      <section className="hero">
        <div className="hero-glow" />
        <div className="container">
          <div className="hero-badge">
            <span>✦</span> Powered by Claude AI + OpenAI Whisper
          </div>
          <h1>
            The AI Interviewer That Thinks<br />
            <span className="gradient-text">Like a Senior Engineer</span>
          </h1>
          <p className="hero-subtitle">
            InterviewIQ conducts adaptive, voice-driven technical interviews — evaluating both your code and how you think. No scripts. No fixed questions. Just a real conversation.
          </p>
          <div className="hero-cta">
            <Link to="/login?tab=register" className="btn btn-primary btn-lg">
              Start Your Interview <ChevronRight size={18} />
            </Link>
            <Link to="/login" className="btn btn-ghost btn-lg">
              Sign In
            </Link>
          </div>

          {/* Fake terminal preview */}
          <div className="terminal glass">
            <div className="terminal-header">
              <span className="dot red" /><span className="dot yellow" /><span className="dot green" />
              <span className="terminal-title">InterviewIQ — Live Session</span>
            </div>
            <div className="terminal-body">
              <p><span className="ai">🤖 AI:</span> Tell me about the time complexity of a binary search tree lookup.</p>
              <p><span className="user">👤 You:</span> A balanced BST lookup is O(log n) because we halve the search space at each node...</p>
              <p><span className="ai">🤖 AI:</span> Great. What happens in the worst case with an unbalanced tree, and how would you fix that?</p>
              <p className="cursor-blink">▌</p>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      {/* <section className="stats-strip">
        <div className="container">
          <div className="stats-grid">
            {stats.map(s => (
              <div key={s.label} className="stat-item">
                <span className="stat-value gradient-text">{s.value}</span>
                <span className="stat-label">{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section> */}

      {/* Features */}
      <section className="features">
        <div className="container">
          <div className="section-header">
            <h2>Everything you need to <span className="gradient-text">ace the interview</span></h2>
            <p>Built for candidates who want more than just practice — they want to understand exactly how they think under pressure.</p>
          </div>
          <div className="features-grid">
            {features.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="feature-card glass">
                <div className="feature-icon"><Icon size={24} /></div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Topics */}
      <section className="topics">
        <div className="container">
          <div className="section-header">
            <h2>Interview on any <span className="gradient-text">topic</span></h2>
            <p>From low-level algorithms to system design — pick your battlefield.</p>
          </div>
          <div className="topics-grid">
            {topics.map(t => (
              <div key={t} className="topic-pill glass">
                <CheckCircle size={16} style={{ color: 'var(--accent-secondary)' }} />
                {t}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Banner */}
      <section className="cta-banner">
        <div className="container">
          <div className="cta-card glass">
            <h2>Ready to get hired?</h2>
            <p>Start a free interview session right now. No credit card required.</p>
            <Link to="/login?tab=register" className="btn btn-primary btn-lg">
              Begin Your First Interview <ChevronRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="footer">
        <div className="container">
          <p className="logo" style={{ fontSize: '1.1rem', justifyContent: 'center', display: 'flex', gap: '8px' }}>
            <Mic size={18} /> InterviewIQ
          </p>
          <p style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '8px', fontSize: '0.85rem' }}>
            © {new Date().getFullYear()} InterviewIQ · Built for developers, by developers.
          </p>
        </div>
      </footer>
    </div>
  );
}
