import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../api';
import Navbar from '../components/Navbar';
import { BarChart3, TrendingUp, TrendingDown, Target, CheckCircle2, XCircle, Lightbulb, ArrowRight, RefreshCw, MessageSquare } from 'lucide-react';
import './ReportPage.css';

const RECOMMENDATION_META = {
  STRONG_HIRE:    { label: 'Strong Hire',    color: '#22D3A0', bg: 'rgba(34,211,160,0.12)' },
  HIRE:           { label: 'Hire',           color: '#6C63FF', bg: 'rgba(108,99,255,0.12)' },
  NO_HIRE:        { label: 'No Hire',        color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  STRONG_NO_HIRE: { label: 'Strong No Hire', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' },
};

function ScoreRing({ score, label, color = 'var(--accent-primary)' }) {
  const pct = (score / 10) * 100;
  const circ = 2 * Math.PI * 44;
  const offset = circ - (pct / 100) * circ;
  return (
    <div className="score-ring-wrap">
      <svg viewBox="0 0 100 100" className="score-ring">
        <circle cx="50" cy="50" r="44" fill="none" stroke="var(--border)" strokeWidth="8" />
        <circle
          cx="50" cy="50" r="44" fill="none"
          stroke={color} strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 50 50)"
          style={{ transition: 'stroke-dashoffset 1s ease' }}
        />
        <text x="50" y="54" textAnchor="middle" fill={color} fontSize="22" fontWeight="700">{score}</text>
      </svg>
      <span className="ring-label">{label}</span>
    </div>
  );
}

export default function ReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [interview, setInterview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  useEffect(() => {
    setLoading(true);
    api.get(`/reports/${id}`)
      .then(r => setInterview(r.data))
      .catch(err => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  const regenerate = async () => {
    setRegenerating(true);
    try {
      const { data } = await api.post(`/reports/${id}/regenerate`);
      setInterview(prev => ({ ...prev, finalReport: data.finalReport, report: data.finalReport }));
    } catch (err) {
      alert(errorMessage(err, 'Could not regenerate the report.'));
    } finally {
      setRegenerating(false);
    }
  };

  if (loading) return (
    <>
      <Navbar />
      <div className="loading-center"><div className="spinner" /><p>Loading your report…</p></div>
    </>
  );

  if (error) return (
    <>
      <Navbar />
      <div className="loading-center">
        <p style={{ color: 'var(--danger, #EF4444)' }}>{error}</p>
        <button className="btn btn-ghost" onClick={() => navigate('/dashboard')}>
          Back to Dashboard
        </button>
      </div>
    </>
  );

  if (!interview?.finalReport) return (
    <>
      <Navbar />
      <div className="loading-center">
        <p>Report not yet generated. Please finish your interview first.</p>
        <button className="btn btn-ghost" onClick={() => navigate(`/interview/${id}`)}>
          Resume Interview
        </button>
      </div>
    </>
  );

  const report = interview.finalReport;
  const rec = RECOMMENDATION_META[report.recommendation] || RECOMMENDATION_META.NO_HIRE;

  return (
    <div className="page">
      <Navbar />
      <div className="container report">

        {/* Header */}
        <div className="report-header">
          <div>
            <p className="report-super">Interview Report</p>
            <h1 style={{ fontSize: '2rem' }}>{interview.topic}</h1>
            <p style={{ marginTop: 8 }}>{new Date(interview.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })} · {interview.difficulty}</p>
          </div>
          <div className="rec-badge" style={{ background: rec.bg, border: `1px solid ${rec.color}30` }}>
            <BarChart3 size={20} style={{ color: rec.color }} />
            <div>
              <p className="rec-label">Recommendation</p>
              <p className="rec-value" style={{ color: rec.color }}>{rec.label}</p>
            </div>
          </div>
        </div>

        {/* Score Rings */}
        <div className="glass score-row">
          <ScoreRing score={report.overallScore} label="Overall" />
          <div className="score-divider" />
          <ScoreRing score={report.codeQuality?.score}          label="Code Quality"    color="#6C63FF" />
          <div className="score-divider" />
          <ScoreRing score={report.communicationQuality?.score} label="Communication"   color="#38BDF8" />
          <div className="score-divider" />
          <ScoreRing score={report.problemSolving?.score}       label="Problem Solving" color="#22D3A0" />
        </div>

        {/* Summary */}
        <div className="glass report-summary">
          <p className="section-label"><Target size={16} /> Summary</p>
          <p style={{ fontSize: '1.05rem', lineHeight: 1.7 }}>{report.summary}</p>
        </div>

        {/* Strengths & Weaknesses */}
        <div className="sw-row">
          <div className="glass sw-card strengths">
            <p className="section-label"><TrendingUp size={16} /> Strengths</p>
            <ul className="sw-list">
              {report.strengths?.map((s, i) => (
                <li key={i}><CheckCircle2 size={15} className="sw-icon green" /> {s}</li>
              ))}
            </ul>
          </div>
          <div className="glass sw-card weaknesses">
            <p className="section-label"><TrendingDown size={16} /> Areas to Improve</p>
            <ul className="sw-list">
              {report.weaknesses?.map((w, i) => (
                <li key={i}><XCircle size={15} className="sw-icon red" /> {w}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Detailed Feedback */}
        <div className="fb-row">
          {[
            { key: 'codeQuality',          label: 'Code Quality',    color: '#6C63FF' },
            { key: 'communicationQuality', label: 'Communication',   color: '#38BDF8' },
            { key: 'problemSolving',       label: 'Problem Solving', color: '#22D3A0' },
          ].map(({ key, label, color }) => report[key] && (
            <div key={key} className="glass fb-card">
              <div className="fb-score" style={{ background: `${color}20`, color }}>
                {report[key].score}/10
              </div>
              <div>
                <h4>{label}</h4>
                <p style={{ marginTop: 6, fontSize: '0.9rem' }}>{report[key].feedback}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Tips */}
        {report.improvementTips?.length > 0 && (
          <div className="glass tips-card">
            <p className="section-label"><Lightbulb size={16} /> Improvement Tips</p>
            <ul className="tips-list">
              {report.improvementTips.map((tip, i) => (
                <li key={i}><span className="tip-num">{i + 1}</span>{tip}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Transcript */}
        {interview.transcript?.length > 0 && (
          <div className="glass transcript-card">
            <button className="transcript-toggle" onClick={() => setShowTranscript(v => !v)}>
              <span className="section-label" style={{ marginBottom: 0 }}>
                <MessageSquare size={16} /> Full Transcript ({interview.transcript.length} messages)
              </span>
              <span className="transcript-chevron">{showTranscript ? '−' : '+'}</span>
            </button>

            {showTranscript && (
              <div className="transcript-list">
                {interview.transcript.map((m, i) => (
                  <div key={i} className={`transcript-turn ${m.role === 'AI' ? 'ai' : 'candidate'}`}>
                    <span className="transcript-role">{m.role === 'AI' ? 'Interviewer' : 'You'}</span>
                    <p>{m.text}</p>
                    {m.codeSnapshot && <pre className="transcript-code">{m.codeSnapshot}</pre>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="report-actions">
          <button className="btn btn-ghost" onClick={() => navigate('/dashboard')}>
            Back to Dashboard
          </button>
          <button className="btn btn-ghost" onClick={regenerate} disabled={regenerating}>
            {regenerating
              ? <><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Re-evaluating…</>
              : <><RefreshCw size={16} /> Regenerate Report</>}
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>
            Start New Interview <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
