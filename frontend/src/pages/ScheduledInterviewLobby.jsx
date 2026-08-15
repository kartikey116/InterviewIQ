import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getScheduledInterview, activateScheduledInterview, errorMessage } from '../api';
import Navbar from '../components/Navbar';
import {
  CheckCircle2, AlertTriangle, Zap, FileText, Briefcase,
  Clock, Target, ChevronRight, BookOpen, ArrowLeft,
} from 'lucide-react';
import './ScheduledInterviewLobby.css';

const CATEGORY_LABELS = {
  technical:  { label: 'Technical',       color: '#6c63ff', bg: 'rgba(108,99,255,0.12)'  },
  project:    { label: 'Project Deep-dive', color: '#22d3a0', bg: 'rgba(34,211,160,0.12)' },
  behavioral: { label: 'Behavioral',      color: '#f59e0b', bg: 'rgba(245,158,11,0.12)'  },
  gap:        { label: 'Gap Probing',     color: '#ef4444', bg: 'rgba(239,68,68,0.12)'   },
};

export default function ScheduledInterviewLobby() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [si, setSi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getScheduledInterview(id)
      .then(r => setSi(r.data))
      .catch(err => setError(errorMessage(err, 'Interview not found.')))
      .finally(() => setLoading(false));
  }, [id]);

  const handleEnter = async () => {
    setActivating(true);
    setError('');
    try {
      const { data } = await activateScheduledInterview(id);
      navigate(`/interview/${data.interview.id}`, {
        state: {
          initial: data,
          scheduledInterviewId: id,
          durationMinutes: si.durationMinutes,
        },
      });
    } catch (err) {
      setError(errorMessage(err, 'Failed to start the interview. Please try again.'));
      setActivating(false);
    }
  };

  if (loading) return (
    <div className="page">
      <Navbar />
      <div className="container" style={{ display: 'flex', justifyContent: 'center', paddingTop: 120 }}>
        <div className="spinner" style={{ width: 40, height: 40 }} />
      </div>
    </div>
  );

  if (error && !si) return (
    <div className="page">
      <Navbar />
      <div className="container" style={{ textAlign: 'center', paddingTop: 80 }}>
        <AlertTriangle size={48} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
        <h2>{error}</h2>
        <button className="btn btn-ghost" onClick={() => navigate('/dashboard')}>← Dashboard</button>
      </div>
    </div>
  );

  const profile = si?.candidateProfile || {};
  const questions = si?.questionBank || [];
  const questionsByCategory = questions.reduce((acc, q) => {
    const cat = q.category || 'technical';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(q);
    return acc;
  }, {});

  const isReady = ['READY', 'PENDING', 'ACTIVE'].includes(si?.status);

  return (
    <div className="page">
      <Navbar />
      <div className="container lobby-container">

        {/* Back */}
        <button className="btn btn-ghost lobby-back" onClick={() => navigate('/dashboard')}>
          <ArrowLeft size={16} /> Dashboard
        </button>

        {/* Hero */}
        <div className="lobby-hero glass">
          <div className="lobby-hero-badge">
            <Target size={20} /> Scheduled Interview
          </div>
          <h1 className="lobby-title">
            🎯 {si.targetDesignation}
          </h1>
          <div className="lobby-meta">
            <span><FileText size={14} /> {si.resumeFileName}</span>
            <span><Briefcase size={14} /> {si.yearsOfExperience} years experience</span>
            <span><Clock size={14} /> {si.durationMinutes} minute session</span>
            <span><BookOpen size={14} /> {questions.length} questions prepared</span>
          </div>
          <div className="lobby-scheduled-time">
            📅 Scheduled for {new Date(si.scheduledAt).toLocaleString()}
          </div>
        </div>

        <div className="lobby-grid">

          {/* Candidate Profile Panel */}
          <div className="lobby-panel glass">
            <h3 className="panel-title">
              <CheckCircle2 size={18} style={{ color: 'var(--success)' }} /> Your Strengths for This Role
            </h3>

            {profile.skills?.length > 0 && (
              <div className="profile-section">
                <p className="profile-section-label">SKILLS DETECTED</p>
                <div className="skill-tags">
                  {profile.skills.map(skill => (
                    <span key={skill} className="skill-tag">{skill}</span>
                  ))}
                </div>
              </div>
            )}

            {profile.projects?.length > 0 && (
              <div className="profile-section">
                <p className="profile-section-label">PROJECTS WE'LL DISCUSS</p>
                <div className="project-list">
                  {profile.projects.map((p, i) => (
                    <div key={i} className="project-item">
                      <strong>{p.name}</strong>
                      <p>{p.description}</p>
                      <div className="project-tech">
                        {(p.tech || []).map(t => <span key={t} className="tech-chip">{t}</span>)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {profile.companies?.length > 0 && (
              <div className="profile-section">
                <p className="profile-section-label">COMPANIES</p>
                <div className="skill-tags">
                  {profile.companies.map(c => <span key={c} className="skill-tag company">{c}</span>)}
                </div>
              </div>
            )}
          </div>

          {/* Gap Areas Panel */}
          <div className="lobby-panel glass">
            <h3 className="panel-title">
              <AlertTriangle size={18} style={{ color: '#f59e0b' }} /> Areas the Interviewer May Probe
            </h3>
            <p className="panel-subtitle">
              The AI has identified these as gaps between your resume and the target role.
              Use the time before your interview to brush up on these.
            </p>

            {profile.gapAreas?.length > 0 ? (
              <div className="gap-list">
                {profile.gapAreas.map((gap, i) => (
                  <div key={i} className="gap-item">
                    <span className="gap-num">{i + 1}</span>
                    <span>{gap}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                No significant gaps detected — great resume for this role!
              </p>
            )}

            {/* Question category breakdown */}
            <div className="profile-section" style={{ marginTop: 24 }}>
              <p className="profile-section-label">QUESTION BREAKDOWN</p>
              <div className="category-breakdown">
                {Object.entries(questionsByCategory).map(([cat, qs]) => {
                  const meta = CATEGORY_LABELS[cat] || CATEGORY_LABELS.technical;
                  return (
                    <div key={cat} className="category-row">
                      <span
                        className="category-badge"
                        style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.color}40` }}
                      >
                        {meta.label}
                      </span>
                      <span className="category-count">{qs.length} questions</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Enter CTA */}
        {error && <p className="lobby-error">{error}</p>}

        <div className="lobby-cta">
          {si.status === 'ACTIVE' && si.linkedInterviewId ? (
            <div style={{ textAlign: 'center' }}>
              <p style={{ color: 'var(--text-muted)', marginBottom: 12 }}>This interview was already activated.</p>
              <button className="btn btn-primary lobby-enter-btn" onClick={() => navigate(`/interview/${si.linkedInterviewId}`)}>
                <Zap size={20} /> Rejoin Interview
              </button>
            </div>
          ) : isReady ? (
            <button
              className="btn btn-primary lobby-enter-btn"
              onClick={handleEnter}
              disabled={activating}
            >
              {activating
                ? <><span className="spinner" style={{ width: 20, height: 20, borderWidth: 2 }} /> Starting Interview…</>
                : <><Zap size={20} /> Enter Interview <ChevronRight size={18} /></>
              }
            </button>
          ) : (
            <div className="lobby-waiting">
              <Clock size={20} />
              <span>Interview opens at {new Date(si.scheduledAt).toLocaleString()}</span>
            </div>
          )}
          <p className="lobby-cta-hint">
            The AI interviewer has read your resume and is ready to conduct a personalised {si.durationMinutes}-minute session.
          </p>
        </div>

      </div>
    </div>
  );
}
