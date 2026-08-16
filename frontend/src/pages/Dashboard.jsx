import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authStore';
import api, {
  scheduleInterview, getScheduledInterviews, cancelScheduledInterview,
  createWsConnection, errorMessage,
} from '../api';
import Navbar from '../components/Navbar';
import {
  Plus, Mic, Clock, CheckCircle2, XCircle, ChevronRight, BarChart3,
  Calendar, Upload, FileText, Bell, Zap, Target, Briefcase,
  Brain, Sparkles, Loader2,
} from 'lucide-react';
import './Dashboard.css';

const TOPICS = ['Data Structures & Algorithms', 'System Design', 'React & Frontend', 'Node.js & Backend', 'SQL & Databases', 'Flutter & Dart', 'Behavioural', 'Dynamic Programming', 'Object-Oriented Design'];
const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];
const DURATION_OPTIONS = [
  { value: 30, label: '30 min', sub: 'Quick round' },
  { value: 60, label: '1 hour', sub: 'Standard' },
  { value: 90, label: '90 min', sub: 'Deep dive' },
];
const DESIGNATION_SUGGESTIONS = [
  'Software Engineer', 'Senior Software Engineer', 'Frontend Engineer',
  'Senior Frontend Engineer', 'Backend Engineer', 'Full Stack Engineer',
  'Engineering Manager', 'DevOps Engineer', 'Data Engineer',
  'Mobile Engineer', 'Staff Engineer', 'Principal Engineer',
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCountdown(scheduledAt) {
  const diff = new Date(scheduledAt) - Date.now();
  if (diff <= 0) return { text: 'Ready!', cls: 'ready-text' };
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs  = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return { text: `${days}d ${hrs}h`, cls: '' };
  if (hrs > 0)  return { text: `${hrs}h ${mins}m`, cls: '' };
  if (mins > 5) return { text: `${mins}m ${secs}s`, cls: '' };
  return { text: `${mins}m ${secs}s`, cls: 'urgent' };
}

// ── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const map = {
    ONGOING:   { cls: 'badge-ongoing',   icon: Clock,        label: 'Ongoing' },
    COMPLETED: { cls: 'badge-completed', icon: CheckCircle2, label: 'Completed' },
    ABANDONED: { cls: 'badge-abandoned', icon: XCircle,      label: 'Abandoned' },
  };
  const { cls, icon: Icon, label } = map[status] || map.ONGOING;
  return (
    <span className={`badge ${cls}`}>
      <Icon size={12} /> {label}
    </span>
  );
}

function UpcomingCard({ si, onJoin, onCancel }) {
  const [countdown, setCountdown] = useState(formatCountdown(si.scheduledAt));
  const isReady = si.status === 'READY' || countdown.cls === 'ready-text';

  useEffect(() => {
    if (isReady) return;
    const timer = setInterval(() => setCountdown(formatCountdown(si.scheduledAt)), 1000);
    return () => clearInterval(timer);
  }, [si.scheduledAt, isReady]);

  return (
    <div className={`upcoming-card glass ${isReady ? 'status-ready' : ''}`}>
      <div className="upcoming-card-left">
        <div className={`upcoming-icon ${isReady ? 'ready' : ''}`}>
          {isReady ? <Zap size={20} /> : <Calendar size={20} />}
        </div>
        <div>
          <h4>🎯 {si.targetDesignation}</h4>
          <div className="upcoming-meta">
            <span className="meta-chip"><FileText size={10} style={{ display: 'inline', marginRight: 3 }} />{si.resumeFileName}</span>
            <span className="meta-chip">{si.yearsOfExperience} yrs exp</span>
            <span className="meta-chip">{si.durationMinutes} min</span>
            <span className="meta-chip">{new Date(si.scheduledAt).toLocaleString()}</span>
          </div>
        </div>
      </div>
      <div className="upcoming-card-right">
        {!isReady && (
          <div className={`countdown-display ${countdown.cls}`}>{countdown.text}</div>
        )}
        <button
          className="btn-join"
          disabled={!isReady}
          onClick={() => onJoin(si)}
        >
          {isReady ? '🚀 Join Now' : 'Waiting…'}
        </button>
        <button className="btn-cancel-sm" onClick={() => onCancel(si.id)}>Cancel</button>
      </div>
    </div>
  );
}

// ── Schedule Modal ────────────────────────────────────────────────────────────

function ScheduleModal({ onClose, onSuccess }) {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [yearsExp, setYearsExp] = useState(3);
  const [designation, setDesignation] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [duration, setDuration] = useState(60);
  const [submitting, setSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState(0);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState('');

  const SCHEDULING_PIPELINE = [
    {
      id: 0,
      title: 'Extracting Resume Data',
      desc: 'Parsing PDF/DOCX structure & reading technical background...',
      icon: FileText,
    },
    {
      id: 1,
      title: 'Synthesizing Candidate Profile',
      desc: 'Mapping frameworks, project milestones, and experience depth...',
      icon: Brain,
    },
    {
      id: 2,
      title: `Benchmarking for ${designation.trim() || 'Target Role'}`,
      desc: 'Evaluating competency standards and pinpointing key focus topics...',
      icon: Target,
    },
    {
      id: 3,
      title: 'Crafting Personalized Question Bank',
      desc: 'Formulating 20 tailored architecture, coding, and behavioral questions...',
      icon: Sparkles,
    },
    {
      id: 4,
      title: 'Locking Slot & Initializing Arena',
      desc: 'Registering real-time notifications and readying AI voice agent...',
      icon: Zap,
    },
  ];

  const minDateTime = new Date(Date.now() + 5 * 60 * 1000)
    .toISOString().slice(0, 16); // at least 5 min in future

  const handleFileDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer?.files?.[0] || e.target.files?.[0];
    if (dropped) setFile(dropped);
  };

  const step1Valid = file && designation.trim();
  const step2Valid = scheduledAt && duration;

  const handleSubmit = async () => {
    setError('');
    setSubmitting(true);
    setSubmitPhase(0);
    setIsSuccess(false);

    let currentPhase = 0;
    const progressInterval = setInterval(() => {
      currentPhase += 1;
      if (currentPhase < 4) {
        setSubmitPhase(currentPhase);
      }
    }, 1800);

    try {
      const fd = new FormData();
      fd.append('resume', file);
      fd.append('yearsOfExperience', yearsExp);
      fd.append('targetDesignation', designation.trim());
      fd.append('scheduledAt', new Date(scheduledAt).toISOString());
      fd.append('durationMinutes', duration);

      await scheduleInterview(fd);

      clearInterval(progressInterval);
      setSubmitPhase(4);
      setIsSuccess(true);

      setTimeout(() => {
        onSuccess();
      }, 1400);
    } catch (err) {
      clearInterval(progressInterval);
      setSubmitting(false);
      setError(errorMessage(err, 'Failed to schedule interview. Please try again.'));
    }
  };

  const progressPercent = isSuccess
    ? 100
    : Math.min(95, Math.round(((submitPhase + 1) / SCHEDULING_PIPELINE.length) * 100));

  return (
    <div className="modal-overlay" onClick={!submitting ? onClose : undefined}>
      <div className="modal glass schedule-modal-container" onClick={e => e.stopPropagation()}>

        {/* ── SUBMITTING: Animated AI Pipeline View ── */}
        {submitting ? (
          <div className="scheduling-pipeline-view">
            {/* Animated AI Core Header */}
            <div className="pipeline-header">
              <div className={`ai-orb-wrapper ${isSuccess ? 'success' : ''}`}>
                <div className="ai-orb-glow" />
                <div className="ai-orb-ring" />
                <div className="ai-orb-core">
                  {isSuccess ? (
                    <CheckCircle2 size={32} className="text-success-glow" />
                  ) : (
                    <Sparkles size={28} className="ai-sparkle-anim" />
                  )}
                </div>
              </div>
              <h3>{isSuccess ? 'Interview Arena Ready! 🎉' : 'Generating AI Interview Arena'}</h3>
              <p className="pipeline-subtitle">
                {isSuccess
                  ? 'All 20 questions generated & schedule locked. Redirecting to dashboard...'
                  : `Grounding questions in ${file?.name} for ${designation}`}
              </p>
            </div>

            {/* Glowing Shimmer Progress Bar */}
            <div className="pipeline-progress-wrapper">
              <div className="pipeline-progress-labels">
                <span>{isSuccess ? '✅ Pipeline Complete' : 'AI Preparation in progress...'}</span>
                <span className="pipeline-pct-label">{progressPercent}%</span>
              </div>
              <div className="pipeline-progress-bar">
                <div
                  className={`pipeline-progress-fill ${isSuccess ? 'success' : ''}`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Step-by-Step Live Animation Feed */}
            <div className="pipeline-steps-list">
              {SCHEDULING_PIPELINE.map((item, idx) => {
                const isStepDone = isSuccess || submitPhase > idx;
                const isStepCurrent = !isSuccess && submitPhase === idx;
                const isStepPending = !isSuccess && submitPhase < idx;
                const StepIcon = item.icon;

                return (
                  <div
                    key={item.id}
                    className={`pipeline-step-card ${isStepDone ? 'done' : ''} ${isStepCurrent ? 'active' : ''} ${isStepPending ? 'pending' : ''}`}
                  >
                    <div className="pipeline-step-badge">
                      {isStepDone ? (
                        <CheckCircle2 size={16} />
                      ) : isStepCurrent ? (
                        <Loader2 size={16} className="spinner-icon-anim" />
                      ) : (
                        <StepIcon size={14} />
                      )}
                    </div>
                    <div className="pipeline-step-info">
                      <div className="pipeline-step-title">
                        {item.title}
                        {isStepCurrent && <span className="live-pulse-dot" />}
                      </div>
                      <div className="pipeline-step-desc">{item.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Context Meta Badges */}
            <div className="pipeline-meta-bar">
              <span className="pipeline-chip"><Target size={12} /> {designation}</span>
              <span className="pipeline-chip"><FileText size={12} /> {file?.name}</span>
              <span className="pipeline-chip"><Clock size={12} /> {duration} min</span>
            </div>
          </div>
        ) : (
          /* ── REGULAR FORM VIEW ── */
          <>
            {/* Step Indicator */}
            <div className="step-indicator">
              <div className={`step-dot ${step === 1 ? 'active' : 'done'}`}>
                {step === 1 ? '1' : <CheckCircle2 size={14} />}
              </div>
              <div className={`step-line ${step > 1 ? 'done' : ''}`} />
              <div className={`step-dot ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>2</div>
            </div>

            {step === 1 && (
              <>
                <h2>Schedule Interview</h2>
                <p style={{ marginBottom: 28, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Upload your resume and tell us what role you're targeting.
                </p>

                {/* Drop Zone */}
                <div className="input-group" style={{ marginBottom: 20 }}>
                  <label>Resume File (PDF, DOCX, or image)</label>
                  <div
                    className={`drop-zone ${dragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`}
                    onDragOver={e => { e.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleFileDrop}
                  >
                    <input type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" onChange={handleFileDrop} />
                    <div className={`drop-zone-icon ${file ? 'success' : ''}`}>
                      {file ? <CheckCircle2 size={24} /> : <Upload size={24} />}
                    </div>
                    {file ? (
                      <>
                        <p className="file-name">{file.name}</p>
                        <p className="file-size">{formatFileSize(file.size)}</p>
                      </>
                    ) : (
                      <>
                        <p>Drag & drop your resume here</p>
                        <p style={{ marginTop: 4 }}>or click to browse</p>
                      </>
                    )}
                  </div>
                </div>

                {/* Target Designation */}
                <div className="input-group" style={{ marginBottom: 20 }}>
                  <label>Target Role / Designation</label>
                  <input
                    className="input"
                    placeholder="e.g. Senior Frontend Engineer"
                    value={designation}
                    onChange={e => setDesignation(e.target.value)}
                  />
                  <div className="desig-suggestions">
                    {DESIGNATION_SUGGESTIONS.map(d => (
                      <button
                        key={d}
                        className={`desig-chip ${designation === d ? 'active' : ''}`}
                        onClick={() => setDesignation(d)}
                        type="button"
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Experience Slider */}
                <div className="input-group" style={{ marginBottom: 28 }}>
                  <label>
                    Years of Experience —{' '}
                    <span className="exp-value-badge">
                      {yearsExp === 20 ? '20+ years' : `${yearsExp} ${yearsExp === 1 ? 'year' : 'years'}`}
                    </span>
                  </label>
                  <div className="exp-slider-wrap">
                    <input
                      type="range"
                      min={0} max={20} step={1}
                      value={yearsExp}
                      onChange={e => setYearsExp(Number(e.target.value))}
                    />
                    <div className="exp-slider-labels"><span>Fresher</span><span>20+ years</span></div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                  <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 2, justifyContent: 'center' }}
                    disabled={!step1Valid}
                    onClick={() => setStep(2)}
                  >
                    <ChevronRight size={16} /> Next: Schedule Time
                  </button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h2>Pick a Time</h2>
                <p style={{ marginBottom: 28, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  The AI will prepare your personalised question bank instantly. Show up at your scheduled time.
                </p>

                {/* Date & Time */}
                <div className="input-group" style={{ marginBottom: 20 }}>
                  <label>Interview Date & Time</label>
                  <input
                    className="input"
                    type="datetime-local"
                    min={minDateTime}
                    value={scheduledAt}
                    onChange={e => setScheduledAt(e.target.value)}
                  />
                </div>

                {/* Duration */}
                <div className="input-group" style={{ marginBottom: 24 }}>
                  <label>Interview Duration</label>
                  <div className="duration-pills">
                    {DURATION_OPTIONS.map(opt => (
                      <button
                        key={opt.value}
                        className={`dur-pill ${duration === opt.value ? 'active' : ''}`}
                        onClick={() => setDuration(opt.value)}
                        type="button"
                      >
                        {opt.label}
                        <span>{opt.sub}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Confirmation Summary */}
                {scheduledAt && (
                  <div className="confirm-summary">
                    <div className="confirm-row">
                      <span>🎯 Role</span>
                      <span>{designation}</span>
                    </div>
                    <div className="confirm-row">
                      <span>📄 Resume</span>
                      <span>{file?.name}</span>
                    </div>
                    <div className="confirm-row">
                      <span>💼 Experience</span>
                      <span>{yearsExp === 20 ? '20+ years' : `${yearsExp} years`}</span>
                    </div>
                    <div className="confirm-row">
                      <span>📅 Scheduled</span>
                      <span>{new Date(scheduledAt).toLocaleString()}</span>
                    </div>
                    <div className="confirm-row">
                      <span>⏱ Duration</span>
                      <span>{duration} minutes</span>
                    </div>
                  </div>
                )}

                {error && <p style={{ color: '#ef4444', fontSize: '0.85rem', marginBottom: 16 }}>{error}</p>}

                <div style={{ display: 'flex', gap: 12 }}>
                  <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setStep(1)}>← Back</button>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 2, justifyContent: 'center' }}
                    disabled={!step2Valid || submitting}
                    onClick={handleSubmit}
                  >
                    <Calendar size={16} /> Confirm & Generate Arena
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── WS Toast ─────────────────────────────────────────────────────────────────

function WsToast({ message, onJoin, onDismiss }) {
  const [hiding, setHiding] = useState(false);

  const dismiss = useCallback(() => {
    setHiding(true);
    setTimeout(onDismiss, 300);
  }, [onDismiss]);

  useEffect(() => {
    const t = setTimeout(dismiss, 8000);
    return () => clearTimeout(t);
  }, [dismiss]);

  return (
    <div className={`ws-toast ${hiding ? 'hiding' : ''}`}>
      <div className="ws-toast-icon"><Bell size={18} /></div>
      <div className="ws-toast-body">
        <strong>Interview Ready!</strong>
        <span>{message}</span>
      </div>
      <button className="ws-toast-join" onClick={onJoin}>Join Now →</button>
    </div>
  );
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [interviews, setInterviews] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [form, setForm] = useState({ topic: TOPICS[0], difficulty: 'MEDIUM' });
  const [starting, setStarting] = useState(false);
  const [toast, setToast] = useState(null); // { message, scheduledInterviewId }
  const wsRef = useRef(null);

  const fetchAll = useCallback(async () => {
    try {
      const [ivRes, siRes] = await Promise.all([
        api.get('/interviews'),
        getScheduledInterviews(),
      ]);
      setInterviews(ivRes.data);
      setScheduled(siRes.data.filter(s => {
        if (['CANCELLED', 'COMPLETED'].includes(s.status)) return false;
        
        // Hide interviews that are more than 2 hours past their end time
        const expiryTime = new Date(s.scheduledAt).getTime() + (s.durationMinutes * 60000) + (2 * 3600000);
        if (Date.now() > expiryTime) return false;

        return true;
      }));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // WebSocket — open once on mount, clean up on unmount
  useEffect(() => {
    const ws = createWsConnection({
      onMessage: (msg) => {
        if (msg.type === 'INTERVIEW_READY') {
          // Update the card status in state immediately
          setScheduled(prev => prev.map(s =>
            s.id === msg.scheduledInterviewId ? { ...s, status: 'READY' } : s
          ));
          setToast({
            message: `Your interview for "${msg.targetDesignation}" is ready!`,
            scheduledInterviewId: msg.scheduledInterviewId,
          });
        }
      },
    });
    wsRef.current = ws;
    return () => ws.close();
  }, []);

  const startInterview = async () => {
    setStarting(true);
    try {
      const { data } = await api.post('/interviews/start', form);
      navigate(`/interview/${data.interview.id}`, { state: { initial: data } });
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to start interview');
    } finally {
      setStarting(false);
    }
  };

  const handleJoin = useCallback((si) => {
    navigate(`/scheduled/${si.id}/lobby`);
  }, [navigate]);

  const handleCancel = useCallback(async (id) => {
    if (!window.confirm('Cancel this scheduled interview?')) return;
    try {
      await cancelScheduledInterview(id);
      setScheduled(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      alert(errorMessage(err, 'Failed to cancel'));
    }
  }, []);

  const handleToastJoin = useCallback(() => {
    if (toast) {
      navigate(`/scheduled/${toast.scheduledInterviewId}/lobby`);
      setToast(null);
    }
  }, [toast, navigate]);

  const completed = interviews.filter(i => i.status === 'COMPLETED');
  const avgScore  = completed.length
    ? Math.round(completed.reduce((sum, i) => sum + (i.finalReport?.overallScore || 0), 0) / completed.length * 10)
    : null;

  return (
    <div className="page">
      <Navbar />
      <div className="container dashboard">

        {/* Header */}
        <div className="dash-header">
          <div>
            <h1 style={{ fontSize: '2rem' }}>Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''} 👋</h1>
            <p>Ready to level up your interview skills?</p>
          </div>
          <div className="dash-header-actions">
            <button className="btn btn-ghost" onClick={() => setShowScheduleModal(true)}>
              <Calendar size={18} /> Schedule Interview
            </button>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              <Plus size={18} /> New Interview
            </button>
          </div>
        </div>

        {/* Stats strip */}
        <div className="stats-row">
          {[
            { label: 'Total Sessions',    value: interviews.length,                                      icon: Mic         },
            { label: 'Completed',         value: completed.length,                                       icon: CheckCircle2},
            { label: 'Average Score',     value: avgScore != null ? `${avgScore}%` : '—',                icon: BarChart3   },
            { label: 'Scheduled',         value: scheduled.length,                                        icon: Calendar    },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="stat-card glass">
              <div className="stat-icon"><Icon size={20} /></div>
              <div>
                <div className="stat-num">{value}</div>
                <div className="stat-lbl">{label}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Upcoming Interviews */}
        {scheduled.length > 0 && (
          <div className="upcoming-section">
            <h3 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Target size={20} style={{ color: 'var(--accent-secondary)' }} /> Upcoming Interviews
            </h3>
            <div className="upcoming-list">
              {scheduled.map(si => (
                <UpcomingCard key={si.id} si={si} onJoin={handleJoin} onCancel={handleCancel} />
              ))}
            </div>
          </div>
        )}

        {/* Interview List */}
        <h3 style={{ marginBottom: 16 }}>Your Sessions</h3>

        {loading && <div className="loading-center"><div className="spinner" /></div>}

        {!loading && interviews.length === 0 && (
          <div className="empty-state glass">
            <Mic size={48} style={{ color: 'var(--accent-secondary)', opacity: 0.5 }} />
            <h3>No interviews yet</h3>
            <p>Start your first AI-powered interview session right now.</p>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              <Plus size={16} /> Start Interview
            </button>
          </div>
        )}

        {!loading && interviews.length > 0 && (
          <div className="interviews-list">
            {interviews.map(iv => (
              <div
                key={iv.id}
                className="interview-row glass"
                onClick={() => navigate(iv.status === 'ONGOING' ? `/interview/${iv.id}` : `/report/${iv.id}`)}
              >
                <div className="interview-row-left">
                  <div className="interview-icon"><Mic size={18} /></div>
                  <div>
                    <h4>{iv.topic}</h4>
                    <p style={{ fontSize: '0.8rem', marginTop: '2px' }}>
                      {iv.difficulty} · {iv._count?.messages || 0} messages · {new Date(iv.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="interview-row-right">
                  <StatusBadge status={iv.status} />
                  {iv.finalReport?.overallScore && (
                    <span className="score-chip">{iv.finalReport.overallScore}/10</span>
                  )}
                  <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Instant Interview Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal glass" onClick={e => e.stopPropagation()}>
            <h2>Start New Interview</h2>
            <p style={{ marginBottom: 24 }}>Pick a topic and difficulty. The AI will conduct the session in real time.</p>

            <div className="input-group" style={{ marginBottom: 16 }}>
              <label>Topic</label>
              <select className="input" value={form.topic} onChange={e => setForm(p => ({ ...p, topic: e.target.value }))}>
                {TOPICS.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>

            <div className="input-group" style={{ marginBottom: 28 }}>
              <label>Difficulty</label>
              <div className="difficulty-pills">
                {DIFFICULTIES.map(d => (
                  <button
                    key={d}
                    className={`diff-pill ${form.difficulty === d ? 'active' : ''}`}
                    onClick={() => setForm(p => ({ ...p, difficulty: d }))}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn btn-primary" style={{ flex: 2, justifyContent: 'center' }} onClick={startInterview} disabled={starting}>
                {starting ? <span className="spinner" style={{ width: 18, height: 18, borderWidth: 2 }} /> : <><Mic size={16} /> Start Session</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Modal */}
      {showScheduleModal && (
        <ScheduleModal
          onClose={() => setShowScheduleModal(false)}
          onSuccess={() => {
            setShowScheduleModal(false);
            fetchAll();
          }}
        />
      )}

      {/* WS Toast */}
      {toast && (
        <WsToast
          message={toast.message}
          onJoin={handleToastJoin}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  );
}
