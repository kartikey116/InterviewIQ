import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authStore';
import api from '../api';
import Navbar from '../components/Navbar';
import { Plus, Mic, Clock, CheckCircle2, XCircle, ChevronRight, BarChart3 } from 'lucide-react';
import './Dashboard.css';

const TOPICS = ['Data Structures & Algorithms', 'System Design', 'React & Frontend', 'Node.js & Backend', 'SQL & Databases', 'Flutter & Dart', 'Behavioural', 'Dynamic Programming', 'Object-Oriented Design'];
const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];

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

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ topic: TOPICS[0], difficulty: 'MEDIUM' });
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    api.get('/interviews').then(r => setInterviews(r.data)).catch(console.error).finally(() => setLoading(false));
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

  const completed   = interviews.filter(i => i.status === 'COMPLETED');
  const avgScore    = completed.length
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
          <button className="btn btn-primary" onClick={() => setShowModal(true)}>
            <Plus size={18} /> New Interview
          </button>
        </div>

        {/* Stats strip */}
        <div className="stats-row">
          {[
            { label: 'Total Sessions', value: interviews.length, icon: Mic },
            { label: 'Completed',      value: completed.length,  icon: CheckCircle2 },
            { label: 'Average Score',  value: avgScore != null ? `${avgScore}%` : '—', icon: BarChart3 },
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
              <div key={iv.id} className="interview-row glass" onClick={() => navigate(iv.status === 'ONGOING' ? `/interview/${iv.id}` : `/report/${iv.id}`)}>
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

      {/* New Interview Modal */}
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
    </div>
  );
}
