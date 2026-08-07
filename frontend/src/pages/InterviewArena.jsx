import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import api from '../api';
import { Mic, MicOff, Square, ChevronLeft, Volume2, Code2, Play, HelpCircle } from 'lucide-react';
import './InterviewArena.css';

const RECORDING_LIMIT_MS = 120_000;

export default function InterviewArena() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();

  const [interview, setInterview] = useState(null);
  const [messages, setMessages] = useState([]);
  const [code, setCode] = useState('// Write your solution here\n');
  const [status, setStatus] = useState('idle'); // idle | recording | processing | speaking
  const [audioStatus, setAudioStatus] = useState('');
  const [ended, setEnded] = useState(false);

  // Coding challenge state
  const [currentProblem, setCurrentProblem] = useState(null);
  const [codeEval, setCodeEval] = useState(null);
  const [codingLoading, setCodingLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('voice'); // 'voice' | 'coding'

  const mediaRecorderRef = useRef(null);
  const audioChunksRef   = useRef([]);
  const audioPlayerRef   = useRef(new Audio());
  const timerRef         = useRef(null);
  const transcriptEndRef = useRef(null);

  // Load initial or resume
  useEffect(() => {
    if (state?.initial) {
      const { interview: iv, audioBase64, question } = state.initial;
      setInterview(iv);
      setMessages([{ role: 'AI', text: question }]);
      if (audioBase64) playAudio(audioBase64);
    } else {
      api.get(`/interviews/${id}`).then(r => {
        setInterview(r.data);
        setMessages(r.data.messages || []);
        if (r.data.status === 'COMPLETED') setEnded(true);
      });
    }
    return () => {
      stopRecording();
      audioPlayerRef.current.pause();
    };
  }, [id]);

  useEffect(() => { transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const playAudio = (base64) => {
    const url = `data:audio/mp3;base64,${base64}`;
    audioPlayerRef.current.src = url;
    setStatus('speaking');
    setAudioStatus('AI is speaking…');
    audioPlayerRef.current.play();
    audioPlayerRef.current.onended = () => { setStatus('idle'); setAudioStatus(''); };
  };

  const startRecording = async () => {
    if (status !== 'idle' && status !== 'speaking') return;
    audioPlayerRef.current.pause();
    setStatus('recording');
    setAudioStatus('Listening…');
    audioChunksRef.current = [];

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
    recorder.ondataavailable = e => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
    recorder.onstop = handleStop;
    recorder.start();
    mediaRecorderRef.current = recorder;
    timerRef.current = setTimeout(stopRecording, RECORDING_LIMIT_MS);
  };

  const stopRecording = () => {
    clearTimeout(timerRef.current);
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(t => t.stop());
    }
  };

  const handleStop = useCallback(async () => {
    setStatus('processing');
    setAudioStatus('Analysing your answer…');

    const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
    const formData = new FormData();
    formData.append('audio', blob, 'recording.webm');
    if (code.trim() && code !== '// Write your solution here\n') {
      formData.append('code', code);
    }

    try {
      const { data } = await api.post(`/interviews/${id}/reply`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setMessages(prev => [...prev, { role: 'CANDIDATE', text: data.transcript }]);

      if (data.action === 'end') {
        setMessages(prev => [...prev, { role: 'AI', text: 'Great interview! Generating your report…' }]);
        setEnded(true);
        setStatus('idle');
        setAudioStatus('');
        setTimeout(() => navigate(`/report/${id}`), 2000);
      } else {
        setMessages(prev => [...prev, { role: 'AI', text: data.aiText }]);
        playAudio(data.audioBase64);
      }
    } catch (err) {
      setStatus('idle');
      setAudioStatus('Error processing your answer. Please try again.');
      console.error(err);
    }
  }, [id, code, navigate]);

  const forceFinish = async () => {
    if (!window.confirm('End the interview now and generate your report?')) return;
    try {
      setStatus('processing');
      await api.post(`/interviews/${id}/finish`);
      navigate(`/report/${id}`);
    } catch (err) {
      alert('Failed to end interview');
      setStatus('idle');
    }
  };

  // ── Coding challenge handlers ────────────────────────────────────
  const getCodingProblem = async () => {
    if (!interview) return;
    setCodingLoading(true);
    setCodeEval(null);
    try {
      const { data } = await api.post('/coding/problem', {
        topic: interview.topic,
        difficulty: interview.difficulty,
        interviewId: id,
      });
      setCurrentProblem(data);
      setCode(data.starterCode || '// Write your solution here\n');
      setMessages(prev => [...prev, {
        role: 'AI',
        text: `🎯 Coding Challenge: **${data.title}**\n\n${data.description}`,
      }]);
    } catch (err) {
      alert('Failed to generate problem: ' + (err.response?.data?.error || err.message));
    } finally {
      setCodingLoading(false);
    }
  };

  const evaluateCode = async () => {
    if (!currentProblem) return alert('Get a coding problem first');
    if (!code.trim() || code === '// Write your solution here\n') return alert('Write some code first');
    setCodingLoading(true);
    try {
      const { data } = await api.post('/coding/evaluate', {
        code,
        problem: currentProblem,
        language: 'JavaScript',
        interviewId: id,
      });
      setCodeEval(data);
    } catch (err) {
      alert('Failed to evaluate code: ' + (err.response?.data?.error || err.message));
    } finally {
      setCodingLoading(false);
    }
  };

  const getFollowUp = async () => {
    if (!currentProblem || !codeEval) return;
    setCodingLoading(true);
    try {
      const { data } = await api.post('/coding/followup', {
        code,
        problem: currentProblem,
        previousFeedback: codeEval.feedback,
      });
      setMessages(prev => [...prev, { role: 'AI', text: data.question }]);
      if (interview?.status === 'ONGOING') playAudio && await api.post(`/interviews/${id}/reply`, 
        // Just add as a message, no audio needed
        Object.assign(new FormData(), { append: () => {} })
      );
    } catch (err) {
      alert('Failed to get follow-up: ' + (err.response?.data?.error || err.message));
    } finally {
      setCodingLoading(false);
    }
  };

  const isRecording  = status === 'recording';
  const isProcessing = status === 'processing';
  const isSpeaking   = status === 'speaking';

  return (
    <div className="arena">
      {/* Topbar */}
      <div className="arena-topbar">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/dashboard')}>
          <ChevronLeft size={16} /> Dashboard
        </button>
        <div className="arena-meta">
          <span className="interview-topic">{interview?.topic || 'Loading…'}</span>
          <span className={`badge badge-${(interview?.difficulty || 'MEDIUM').toLowerCase()}`} style={{ fontSize: '0.7rem' }}>
            {interview?.difficulty}
          </span>
        </div>
        {!ended && (
          <button className="btn btn-danger btn-sm" onClick={forceFinish} disabled={isProcessing}>
            <Square size={14} /> End Interview
          </button>
        )}
      </div>

      {/* Arena Body */}
      <div className="arena-body">
        {/* LEFT: Code Editor + Problem */}
        <div className="arena-editor">
          <div className="editor-header">
            <div className="editor-tabs">
              <button className={`editor-tab ${activeTab === 'voice' ? 'active' : ''}`} onClick={() => setActiveTab('voice')}>
                <Mic size={14} /> Voice
              </button>
              <button className={`editor-tab ${activeTab === 'coding' ? 'active' : ''}`} onClick={() => setActiveTab('coding')}>
                <Code2 size={14} /> Coding Round
              </button>
            </div>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>JavaScript</span>
          </div>

          {/* Problem Description (when in coding mode) */}
          {activeTab === 'coding' && (
            <div className="problem-panel">
              {!currentProblem ? (
                <div className="problem-empty">
                  <Code2 size={36} style={{ color: 'var(--accent-secondary)', opacity: 0.5 }} />
                  <p>Generate a coding problem tailored to your interview topic.</p>
                  <button className="btn btn-primary btn-sm" onClick={getCodingProblem} disabled={codingLoading}>
                    {codingLoading ? <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> : <><Code2 size={14} /> Get Coding Problem</>}
                  </button>
                </div>
              ) : (
                <div className="problem-content">
                  <h3>{currentProblem.title}</h3>
                  <p>{currentProblem.description}</p>

                  {currentProblem.examples?.map((ex, i) => (
                    <div key={i} className="example-block">
                      <span className="example-label">Example {i + 1}</span>
                      <code>Input: {ex.input}</code>
                      <code>Output: {ex.output}</code>
                      {ex.explanation && <small>{ex.explanation}</small>}
                    </div>
                  ))}

                  {currentProblem.constraints?.length > 0 && (
                    <div className="constraints">
                      <span>Constraints:</span>
                      <ul>{currentProblem.constraints.map((c, i) => <li key={i}>{c}</li>)}</ul>
                    </div>
                  )}

                  {currentProblem.expectedComplexity && (
                    <div className="complexity-hint">
                      <span>Expected: Time {currentProblem.expectedComplexity.time} · Space {currentProblem.expectedComplexity.space}</span>
                    </div>
                  )}

                  <div className="coding-actions">
                    <button className="btn btn-primary btn-sm" onClick={evaluateCode} disabled={codingLoading}>
                      {codingLoading ? <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> : <><Play size={14} /> Evaluate Code</>}
                    </button>
                    {codeEval && (
                      <button className="btn btn-ghost btn-sm" onClick={getFollowUp} disabled={codingLoading}>
                        <HelpCircle size={14} /> Get Follow-up
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm" onClick={getCodingProblem} disabled={codingLoading}>
                      New Problem
                    </button>
                  </div>

                  {/* Evaluation Result */}
                  {codeEval && (
                    <div className={`eval-result ${codeEval.isCorrect ? 'correct' : 'incorrect'}`}>
                      <div className="eval-header">
                        <span className="eval-score">{codeEval.score}/10</span>
                        <span className={`eval-badge ${codeEval.isCorrect ? 'pass' : 'fail'}`}>
                          {codeEval.isCorrect ? '✅ Correct' : '❌ Needs Work'}
                        </span>
                        <span className="eval-complexity">
                          Time: {codeEval.timeComplexity} · Space: {codeEval.spaceComplexity}
                        </span>
                      </div>
                      <p className="eval-feedback">{codeEval.feedback}</p>
                      {codeEval.issues?.length > 0 && (
                        <ul className="eval-issues">
                          {codeEval.issues.map((iss, i) => <li key={i}>⚠️ {iss}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0 }}>
            <Editor
              height="100%"
              defaultLanguage="javascript"
              value={code}
              onChange={v => setCode(v || '')}
              theme="vs-dark"
              options={{
                fontSize: 14,
                fontFamily: "'JetBrains Mono', monospace",
                minimap: { enabled: false },
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                lineNumbers: 'on',
                wordWrap: 'on',
              }}
            />
          </div>
        </div>

        {/* RIGHT: AI Panel */}
        <div className="arena-panel">
          <div className="transcript">
            {messages.map((msg, i) => (
              <div key={i} className={`message ${msg.role === 'AI' ? 'ai' : 'candidate'}`}>
                <div className="msg-avatar">
                  {msg.role === 'AI' ? '🤖' : '👤'}
                </div>
                <div className="msg-bubble">
                  <span className="msg-role">{msg.role === 'AI' ? 'Interviewer' : 'You'}</span>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</p>
                </div>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          {/* Voice Control */}
          <div className="voice-control">
            {audioStatus && (
              <div className={`audio-status ${isSpeaking ? 'speaking' : ''}`}>
                {isSpeaking && (
                  <div className="wave-bars">
                    {Array.from({ length: 7 }).map((_, i) => <div key={i} className="wave-bar" />)}
                  </div>
                )}
                {isProcessing && <div className="spinner" style={{ width: 20, height: 20, borderWidth: 2 }} />}
                {isRecording && <div className="rec-dot" />}
                <span>{audioStatus}</span>
              </div>
            )}

            {!ended && (
              <div className="voice-buttons">
                {!isRecording ? (
                  <button
                    className={`mic-btn pulse ${isProcessing || isSpeaking ? 'disabled' : ''}`}
                    onClick={startRecording}
                    disabled={isProcessing}
                    title="Click to record your answer"
                  >
                    <Mic size={28} />
                  </button>
                ) : (
                  <button className="mic-btn recording" onClick={stopRecording} title="Stop recording">
                    <MicOff size={28} />
                  </button>
                )}
                <p className="mic-hint">
                  {isRecording
                    ? 'Click to stop recording'
                    : isProcessing
                      ? 'Processing…'
                      : isSpeaking
                        ? <><Volume2 size={14} style={{ display: 'inline' }} /> AI speaking</>
                        : 'Click to answer'}
                </p>
              </div>
            )}

            {ended && (
              <div className="ended-banner">
                <CheckCircle size={24} style={{ color: 'var(--success)' }} />
                <p>Interview complete! Redirecting to your report…</p>
                <button className="btn btn-primary btn-sm" onClick={() => navigate(`/report/${id}`)}>
                  View Report
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CheckCircle({ size, style }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={style}><polyline points="20 6 9 17 4 12" /></svg>;
}
