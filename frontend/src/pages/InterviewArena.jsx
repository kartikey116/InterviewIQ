import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import api, { errorMessage } from '../api';
import { Mic, MicOff, Square, ChevronLeft, Volume2, Code2, Play, HelpCircle } from 'lucide-react';
import ProctoringWrapper from '../components/ProctoringWrapper';
import './InterviewArena.css';

const RECORDING_LIMIT_MS = 120_000;
const DEFAULT_CODE = '// Write your solution here\n';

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
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [proctoringReady, setProctoringReady] = useState(false);

  // Coding challenge state
  const [currentProblem, setCurrentProblem] = useState(null);
  const [codeEval, setCodeEval] = useState(null);
  const [codingLoading, setCodingLoading] = useState(false);
  const [codingError, setCodingError] = useState('');
  const [activeTab, setActiveTab] = useState('voice'); // 'voice' | 'coding'

  const mediaRecorderRef = useRef(null);
  const audioChunksRef   = useRef([]);
  const audioPlayerRef   = useRef(new Audio());
  const timerRef         = useRef(null);
  const transcriptEndRef = useRef(null);

  const [loadError, setLoadError] = useState('');

  useEffect(() => { transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // Load the opening turn handed over by the dashboard, or resume from the API.
  /**
   * Play a base64 clip returned by the API. The MIME type comes from the
   * server (Gemini TTS yields WAV, not mp3) — guessing it breaks playback.
   * Autoplay can be blocked before the first user gesture, so fall back to
   * text-only rather than getting stuck in the 'speaking' state.
   */
  const playAudio = useCallback((base64, mimeType = 'audio/wav') => {
    if (!base64) { setStatus('idle'); setAudioStatus(''); return; }

    const player = audioPlayerRef.current;
    player.src = `data:${mimeType};base64,${base64}`;
    setStatus('speaking');
    setAudioStatus('AI is speaking…');

    const finish = () => { setStatus('idle'); setAudioStatus(''); };
    player.onended = finish;
    player.onerror = finish;

    player.play().catch(() => {
      setStatus('idle');
      setAudioStatus('Audio is blocked by your browser — read the question below.');
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    
    if (!proctoringReady) return;

    if (state?.initial) {
      const { interview: iv, audioBase64, audioMimeType, question } = state.initial;
      setInterview(iv);
      setMessages([{ role: 'AI', text: question }]);
      if (audioBase64) playAudio(audioBase64, audioMimeType);
    } else {
      api.get(`/interviews/${id}`)
        .then(r => {
          if (cancelled) return;
          setInterview(r.data);
          setMessages(r.data.messages || []);
          if (r.data.status !== 'ONGOING') setEnded(true);
        })
        .catch(err => {
          if (!cancelled) setLoadError(errorMessage(err, 'Could not load this interview.'));
        });
    }

    return () => { cancelled = true; };
  }, [id, state, playAudio, proctoringReady]);

  // Stop the mic and audio when leaving the page.
  useEffect(() => {
    const player = audioPlayerRef.current;
    return () => {
      clearTimeout(timerRef.current);
      const rec = mediaRecorderRef.current;
      if (rec?.state === 'recording') rec.stop();
      rec?.stream?.getTracks().forEach(t => t.stop());
      player.pause();
    };
  }, []);

  /** Pick a container the browser can actually record. Safari has no webm. */
  const pickMimeType = () => {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    return candidates.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  };

  const stopRecording = useCallback(() => {
    clearTimeout(timerRef.current);
    const rec = mediaRecorderRef.current;
    if (rec?.state === 'recording') {
      rec.stop();
      rec.stream.getTracks().forEach(t => t.stop());
    }
  }, []);

  const startRecording = async () => {
    if (status === 'recording' || status === 'processing') return;
    audioPlayerRef.current.pause();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      audioChunksRef.current = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      recorder.onstop = () => handleStop(recorder.mimeType || mimeType || 'audio/webm');
      recorder.start();

      mediaRecorderRef.current = recorder;
      setStatus('recording');
      setAudioStatus('Listening…');
      timerRef.current = setTimeout(stopRecording, RECORDING_LIMIT_MS);
    } catch (err) {
      setStatus('idle');
      setAudioStatus(
        err?.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Enable it in your browser settings to answer.'
          : 'No microphone was found. Connect one and try again.'
      );
    }
  };

  const handleStop = useCallback(async (mimeType = 'audio/webm') => {
    const chunks = audioChunksRef.current;
    if (!chunks.length) {
      setStatus('idle');
      setAudioStatus('Nothing was recorded. Try holding the mic a little longer.');
      return;
    }

    setStatus('processing');
    setAudioStatus('Analysing your answer…');

    const container = mimeType.split(';')[0];
    const ext = container.includes('mp4') ? 'm4a' : container.includes('ogg') ? 'ogg' : 'webm';
    const blob = new Blob(chunks, { type: container });

    const formData = new FormData();
    formData.append('audio', blob, `recording.${ext}`);
    if (code.trim() && code !== DEFAULT_CODE) formData.append('code', code);

    try {
      // Let the browser set the multipart boundary — hardcoding the header drops it.
      const { data } = await api.post(`/interviews/${id}/reply`, formData);

      setMessages(prev => [...prev, {
        role: 'CANDIDATE',
        text: data.transcript || '(no audible answer)',
      }]);

      if (data.action === 'end') {
        setMessages(prev => [...prev, { role: 'AI', text: 'That wraps up the interview. Generating your report…' }]);
        setEnded(true);
        setStatus('idle');
        setAudioStatus('');
        setTimeout(() => navigate(`/report/${id}`), 1800);
      } else {
        setMessages(prev => [...prev, { role: 'AI', text: data.aiText }]);
        playAudio(data.audioBase64, data.audioMimeType);
      }
    } catch (err) {
      setStatus('idle');
      setAudioStatus(errorMessage(err, 'Could not process that answer. Please try again.'));
    }
  }, [id, code, navigate, playAudio]);

  const forceFinish = async () => {
    setShowFinishConfirm(false);
    try {
      setStatus('processing');
      setAudioStatus('Generating your report…');
      await api.post(`/interviews/${id}/finish`);
      navigate(`/report/${id}`);
    } catch (err) {
      setStatus('idle');
      setAudioStatus(errorMessage(err, 'Could not end the interview. Please try again.'));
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
      setCode(data.starterCode || DEFAULT_CODE);
      setMessages(prev => [...prev, {
        role: 'AI',
        text: `Coding challenge — ${data.title}\n\n${data.description}`,
      }]);
    } catch (err) {
      setCodingError(errorMessage(err, 'Could not generate a problem.'));
    } finally {
      setCodingLoading(false);
    }
  };

  const evaluateCode = async () => {
    if (!currentProblem) return setCodingError('Generate a coding problem first.');
    if (!code.trim() || code === DEFAULT_CODE) return setCodingError('Write some code before submitting.');
    setCodingLoading(true);
    setCodingError('');
    try {
      const { data } = await api.post('/coding/evaluate', {
        code,
        problem: currentProblem,
        language: 'JavaScript',
        interviewId: id,
      });
      setCodeEval(data);
      setMessages(prev => [...prev, { role: 'AI', text: `Code review — ${data.feedback}` }]);
    } catch (err) {
      setCodingError(errorMessage(err, 'Could not evaluate your code.'));
    } finally {
      setCodingLoading(false);
    }
  };

  const getFollowUp = async () => {
    if (!currentProblem || !codeEval) return;
    setCodingLoading(true);
    setCodingError('');
    try {
      // The API persists the question to the transcript and voices it for us.
      const { data } = await api.post('/coding/followup', {
        code,
        problem: currentProblem,
        previousFeedback: codeEval.feedback,
        interviewId: id,
      });
      setMessages(prev => [...prev, { role: 'AI', text: data.question }]);
      playAudio(data.audioBase64, data.audioMimeType);
    } catch (err) {
      setCodingError(errorMessage(err, 'Could not get a follow-up question.'));
    } finally {
      setCodingLoading(false);
    }
  };

  const isRecording  = status === 'recording';
  const isProcessing = status === 'processing';
  const isSpeaking   = status === 'speaking';

  const handleEditorMount = (editor, monaco) => {
    // Disable right click menu
    editor.onContextMenu((e) => {
      e.event.preventDefault();
    });

    // Disable copy, paste, cut keyboard shortcuts (Ctrl/Cmd + C, V, X)
    editor.onKeyDown((e) => {
      if ((e.ctrlKey || e.metaKey) && (e.keyCode === monaco.KeyCode.KeyC || e.keyCode === monaco.KeyCode.KeyV || e.keyCode === monaco.KeyCode.KeyX)) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
    
    // Hard block native clipboard events on the editor DOM node
    const container = editor.getDomNode();
    if (container) {
      container.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
      container.addEventListener('copy', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
      container.addEventListener('cut', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
    }
  };

  if (loadError) {
    return (
      <div className="loading-center">
        <p style={{ color: 'var(--danger, #EF4444)' }}>{loadError}</p>
        <button className="btn btn-primary btn-sm" onClick={() => navigate('/dashboard')}>
          Back to dashboard
        </button>
      </div>
    );
  }

  return (
    <ProctoringWrapper interviewId={id} onReady={() => setProctoringReady(true)}>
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
          <button className="btn btn-danger btn-sm" onClick={() => setShowFinishConfirm(true)} disabled={isProcessing}>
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
              {codingError && <div className="inline-error" role="alert">{codingError}</div>}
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
              onMount={handleEditorMount}
              options={{
                automaticLayout: true,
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
      
      {showFinishConfirm && (
        <div className="finish-confirm-overlay">
          <div className="finish-confirm-modal">
            <h3>Finish Interview?</h3>
            <p>Are you sure you want to end the interview now and generate your report?</p>
            <div className="finish-confirm-actions">
              <button className="btn btn-ghost" onClick={() => setShowFinishConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={forceFinish}>Finish</button>
            </div>
          </div>
        </div>
      )}
    </ProctoringWrapper>
  );
}

function CheckCircle({ size, style }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={style}><polyline points="20 6 9 17 4 12" /></svg>;
}
