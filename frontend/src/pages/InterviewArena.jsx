import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import api, { errorMessage } from '../api';
import { Mic, MicOff, Square, ChevronLeft, Volume2, Code2, Play, HelpCircle, Clock } from 'lucide-react';
import ProctoringWrapper from '../components/ProctoringWrapper';
import './InterviewArena.css';

const RECORDING_LIMIT_MS = 120_000;
const DEFAULT_CODE = '// Write your solution here\n';

// Consecutive hard recognizer faults (network / audio-capture) before we give up
// on the Web Speech API and upload audio instead. Silence and 'no-speech' are
// normal pauses and never count toward this.
const MAX_CONSECUTIVE_FAULTS = 3;

// Detect Web Speech API support once (Chrome/Edge = true, Firefox/Safari = false)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;

export default function InterviewArena() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const isMounted = useRef(true);

  // Scheduled interview context (set when joining from Lobby)
  const durationMinutes = state?.durationMinutes || null;
  const scheduledInterviewId = state?.scheduledInterviewId || null;

  const [interview, setInterview] = useState(null);
  const [messages, setMessages] = useState([]);
  const [code, setCode] = useState('// Write your solution here\n');
  const [status, setStatus] = useState('idle'); // idle | recording | processing | speaking
  const [audioStatus, setAudioStatus] = useState('');
  const [ended, setEnded] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [proctoringReady, setProctoringReady] = useState(false);

  // Derive language from topic (default JavaScript)
  const derivedLanguage = interview?.topic?.toLowerCase().includes('dart') || interview?.topic?.toLowerCase().includes('flutter')
    ? 'Dart'
    : 'JavaScript';

  // Coding challenge state
  const [currentProblem, setCurrentProblem] = useState(null);
  const [codeEval, setCodeEval] = useState(null);
  const [codingLoading, setCodingLoading] = useState(false);
  const [codingError, setCodingError] = useState('');
  const [activeTab, setActiveTab] = useState('voice'); // 'voice' | 'coding'

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioPlayerRef = useRef(new Audio());
  const timerRef = useRef(null);
  const transcriptEndRef = useRef(null);
  const recognitionRef = useRef(null);   // SpeechRecognition instance
  const finalTextRef = useRef('');      // accumulates final segments

  // Chrome ends recognition on its own after a few seconds of silence, so
  // "did this end because the user asked?" has to be tracked explicitly —
  // otherwise a thinking pause is indistinguishable from a deliberate stop.
  const stopIntentRef = useRef(false);
  const lastErrorRef = useRef('');
  const faultCountRef = useRef(0);
  const useSpeechApiRef = useRef(Boolean(SpeechRecognition));
  const openingPlayedRef = useRef(false);
  const synthPumpRef = useRef(null);

  // Latest-value bridges. Callbacks created in an early render would otherwise
  // keep reading that render's `code`/`status` forever.
  const statusRef = useRef('idle');
  const codeRef = useRef(DEFAULT_CODE);
  const handleSpeechEndRef = useRef(null);
  const handleStopRef = useRef(null);
  const startRecordingRef = useRef(null);
  const startMediaRecorderRef = useRef(null);

  // Live transcript shown while the user is speaking (Web Speech API only)
  const [liveTranscript, setLiveTranscript] = useState('');
  const [loadError, setLoadError] = useState('');

  // Duration timer for scheduled interviews
  const [timeRemaining, setTimeRemaining] = useState(
    durationMinutes ? durationMinutes * 60 : null
  );
  const durationTimerRef = useRef(null);


  // 'checking' until we know the interview is still ONGOING. Holds back the
  // proctoring prompt so a finished interview never asks for screen share.
  const [joinable, setJoinable] = useState(state?.initial ? 'yes' : 'checking');

  // Write through to the ref so async callbacks see the new status immediately
  // rather than on the next render.
  const applyStatus = useCallback((next) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  useEffect(() => { statusRef.current = status; }, [status]);
  useEffect(() => { codeRef.current = code; }, [code]);

  useEffect(() => { transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // Duration countdown for scheduled interviews — auto-finish when time hits 0
  useEffect(() => {
    if (!durationMinutes || !interview || ended) return;

    durationTimerRef.current = setInterval(() => {
      setTimeRemaining(prev => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(durationTimerRef.current);
          // Auto-finish the interview
          api.post(`/interviews/${id}/finish`).catch(console.error);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(durationTimerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interview, durationMinutes, ended]);

  // Load the opening turn handed over by the dashboard, or resume from the API.
  /**
   * Play a base64 clip returned by the API. The MIME type comes from the
   * server (Gemini TTS yields WAV, not mp3) — guessing it breaks playback.
   * Autoplay can be blocked before the first user gesture, so fall back to
   * text-only rather than getting stuck in the 'speaking' state.
   */
  const playAudio = useCallback((base64, mimeType = 'audio/wav', aiText = '', onFinished = null) => {
    // If we have an audio file from the server, play it (legacy fallback)
    if (base64) {
      const player = audioPlayerRef.current;
      player.src = `data:${mimeType};base64,${base64}`;
      applyStatus('speaking');
      setAudioStatus('AI is speaking…');

      let settled = false;
      const finish = () => {
        if (settled) return;   // onended and onerror can both fire
        settled = true;
        applyStatus('idle');
        setAudioStatus('');
        if (onFinished && isMounted.current) onFinished();
      };
      player.onended = finish;
      player.onerror = finish;

      player.play().catch(() => {
        if (settled) return;
        settled = true;
        applyStatus('idle');
        setAudioStatus('Audio is blocked by your browser — read the question below.');
        // Autoplay refusal is not a dead end: the candidate can still read the
        // question, so hand control back instead of stranding them.
        if (onFinished && isMounted.current) onFinished();
      });
      return;
    }

    // If no audio file but we have text, use native browser SpeechSynthesis (fast path)
    if (aiText && 'speechSynthesis' in window) {
      // Cancel any ongoing speech
      clearInterval(synthPumpRef.current);
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(aiText);
      // Optional: Try to pick a decent English voice
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find(v => v.lang.startsWith('en-') && (v.name.includes('Google') || v.name.includes('Samantha') || v.name.includes('Karen')));
      if (preferred) utterance.voice = preferred;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearInterval(synthPumpRef.current);
        applyStatus('idle');
        setAudioStatus('');
        if (onFinished && isMounted.current) onFinished();
      };

      utterance.onstart = () => {
        applyStatus('speaking');
        setAudioStatus('AI is speaking…');
      };
      utterance.onend = finish;
      utterance.onerror = finish;

      window.speechSynthesis.speak(utterance);

      // Chrome silently stops synthesis after ~15s. Nudging pause/resume on a
      // timer keeps long questions from being cut off mid-sentence.
      clearInterval(synthPumpRef.current);
      synthPumpRef.current = setInterval(() => {
        if (!window.speechSynthesis.speaking) {
          clearInterval(synthPumpRef.current);
          return;
        }
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }, 10_000);
      return;
    }

    // Fallback if no audio and no speech synthesis: nothing to voice, but the
    // turn still has to advance or the mic never reopens.
    applyStatus('idle');
    setAudioStatus('');
    if (onFinished && isMounted.current) onFinished();
  }, [applyStatus]);

  // Pre-flight, deliberately NOT gated on proctoringReady: decide whether this
  // interview is still joinable before asking for camera and screen share.
  // Checking after the gate is what made the back button land a finished
  // interview on the security setup screen instead of sending it to Dashboard.
  useEffect(() => {
    let cancelled = false;

    // Always verify against the server, even when the dashboard handed us an
    // opening turn: history.state survives a reload, so `state.initial` can
    // still be present on a page that has since been completed.
    api.get(`/interviews/${id}`)
      .then(r => {
        if (cancelled) return;
        if (r.data.status !== 'ONGOING') {
          // replace, so back from here does not bounce into this arena again
          navigate('/dashboard', { replace: true });
          return;
        }
        // With state.initial the opening effect owns interview/messages —
        // writing them here too would race and duplicate the first question.
        if (!state?.initial) {
          setInterview(r.data);
          setMessages(r.data.messages || []);
        }
        setJoinable('yes');
      })
      .catch(err => {
        if (cancelled) return;
        setLoadError(errorMessage(err, 'Could not load this interview.'));
        setJoinable('error');
      });

    return () => { cancelled = true; };
  }, [id, state, navigate]);

  // Opening question: needs the proctoring gate, since it hands straight over
  // to the mic once the AI stops speaking.
  useEffect(() => {
    if (!proctoringReady || !state?.initial) return;

    const { interview: iv, audioBase64, audioMimeType, question } = state.initial;
    setInterview(iv);
    setMessages([{ role: 'AI', text: question }]);
    // StrictMode runs this effect twice in dev. Playing twice would cancel the
    // first utterance, whose onend then reopens the mic while the second is
    // still speaking — the AI ends up transcribed as the candidate's answer.
    if ((audioBase64 || question) && !openingPlayedRef.current) {
      openingPlayedRef.current = true;
      playAudio(audioBase64, audioMimeType, question, () => startRecordingRef.current?.());
    }
  }, [state, playAudio, proctoringReady]);

  // Stop the mic and audio when leaving the page.
  useEffect(() => {
    isMounted.current = true;
    const player = audioPlayerRef.current;
    return () => {
      isMounted.current = false;
      clearTimeout(timerRef.current);
      clearInterval(synthPumpRef.current);
      const rec = mediaRecorderRef.current;
      if (rec?.state === 'recording') rec.stop();
      rec?.stream?.getTracks().forEach(t => t.stop());
      // abort() rather than stop() — a pending result must not resurrect the
      // turn after the component is gone.
      stopIntentRef.current = true;
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
        recognitionRef.current = null;
      }
      player.pause();
      player.src = '';
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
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

  /**
   * Create a recognition instance with onend wired as the SINGLE finalization
   * path. Chrome ends recognition on its own constantly — silence, no-speech,
   * a network blip — so onend must decide between "the user is done" and "keep
   * listening", rather than assuming the former.
   */
  const spawnRecognition = useCallback(() => {
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      let final = finalTextRef.current;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          final += (final ? ' ' : '') + chunk;
          finalTextRef.current = final;
        } else {
          interim += chunk;
        }
      }
      // Any speech at all means the mic is genuinely working; clear the
      // consecutive-failure budget so a long answer never trips escalation.
      if (final || interim) faultCountRef.current = 0;
      setLiveTranscript(final + (interim ? ' ' + interim : ''));
    };

    recognition.onerror = (e) => {
      lastErrorRef.current = e.error;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        // Permission is gone — restarting would just fail in a loop.
        stopIntentRef.current = true;
        applyStatus('idle');
        setAudioStatus('Microphone access was blocked. Enable it in your browser settings.');
        setLiveTranscript('');
      }
      // Everything else (no-speech, network, audio-capture) is handled in onend,
      // which fires immediately after and owns the restart decision.
    };

    recognition.onend = () => {
      // Superseded instance from a previous turn — ignore it entirely.
      if (recognitionRef.current !== recognition) return;
      if (!isMounted.current) return;
      recognitionRef.current = null;

      const err = lastErrorRef.current;
      lastErrorRef.current = '';

      // Permission revoked, or a deliberate abort() during teardown. onerror
      // already set the right message — submitting an empty turn would stomp it.
      if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'aborted') return;

      // Deliberate stop, or the 2-minute cap: submit.
      if (stopIntentRef.current) {
        handleSpeechEndRef.current?.();
        return;
      }

      // 'no-speech' and a clean end are NOT faults — they are what Chrome does
      // every time the candidate pauses, including before they have said a word.
      // Counting them would degrade a thinking pause into a broken recognizer.
      const isFault = err === 'network' || err === 'audio-capture';
      if (isFault) faultCountRef.current += 1;

      if (faultCountRef.current >= MAX_CONSECUTIVE_FAULTS) {
        clearTimeout(timerRef.current);

        // If words were captured before it broke, submit them — re-recording a
        // partly-given answer is worse than sending what we heard.
        if (finalTextRef.current.trim()) {
          handleSpeechEndRef.current?.();
          return;
        }

        // Recognizer is genuinely unusable and we have nothing. Record audio and
        // let the server transcribe it instead.
        useSpeechApiRef.current = false;
        setAudioStatus('Switching to audio recording — keep speaking your answer.');
        setLiveTranscript('');
        startMediaRecorderRef.current?.();
        return;
      }

      // Ordinary pause: transparently restart. finalTextRef is preserved, so the
      // candidate can think mid-answer without losing what they have said. The
      // turn ends only on an explicit stop or the 2-minute cap.
      try {
        spawnRecognition();
      } catch {
        handleSpeechEndRef.current?.();
      }
    };

    recognition.start();
    recognitionRef.current = recognition;
  }, [applyStatus]);

  const stopRecording = useCallback(() => {
    clearTimeout(timerRef.current);

    // Web Speech API path. onend is already wired as the single finalization
    // path, so flagging intent is all that is needed — it will submit rather
    // than restart. abort() would discard a pending final result; stop() keeps it.
    if (recognitionRef.current) {
      stopIntentRef.current = true;
      try {
        recognitionRef.current.stop();
      } catch {
        // Already dead (Chrome ended it silently). onend will never come, so
        // finalize here or the answer is stranded.
        recognitionRef.current = null;
        handleSpeechEndRef.current?.();
      }
      return;
    }

    // MediaRecorder fallback path
    const rec = mediaRecorderRef.current;
    if (rec?.state === 'recording') {
      rec.stop();
      rec.stream.getTracks().forEach(t => t.stop());
    }
  }, []);

  /** Spin up MediaRecorder for this turn. Used as the fallback on browsers with
   *  no Web Speech API, and as the escalation path when the recognizer fails. */
  const startMediaRecorder = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      audioChunksRef.current = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      recorder.onstop = () => handleStopRef.current?.(recorder.mimeType || mimeType || 'audio/webm');
      recorder.start();

      mediaRecorderRef.current = recorder;
      applyStatus('recording');
      setAudioStatus('Listening…');
      timerRef.current = setTimeout(() => stopRecording(), RECORDING_LIMIT_MS);
    } catch (err) {
      applyStatus('idle');
      setAudioStatus(
        err?.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Enable it in your browser settings to answer.'
          : 'No microphone was found. Connect one and try again.'
      );
    }
  }, [applyStatus, stopRecording]);

  const startRecording = useCallback(async () => {
    if (statusRef.current === 'recording' || statusRef.current === 'processing') return;
    audioPlayerRef.current.pause();

    // Reset intent before any await. A recognizer auto-end that lands during
    // the permission check must be read as "keep listening", not "submit".
    stopIntentRef.current = false;
    lastErrorRef.current = '';
    faultCountRef.current = 0;

    // ── Fast path: Web Speech API (Chrome/Edge) ──────────────────────────────
    if (useSpeechApiRef.current && SpeechRecognition) {
      try {
        // Request mic permission first so we fail fast if denied
        await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop()));
      } catch (err) {
        applyStatus('idle');
        setAudioStatus(
          err?.name === 'NotAllowedError'
            ? 'Microphone access was blocked. Enable it in your browser settings.'
            : 'No microphone was found. Connect one and try again.'
        );
        return;
      }

      finalTextRef.current = '';
      setLiveTranscript('');

      applyStatus('recording');
      setAudioStatus('Listening… (speak your answer)');
      try {
        spawnRecognition();
      } catch {
        // Recognizer refused to start at all — record audio instead rather
        // than leaving a mic button that does nothing.
        useSpeechApiRef.current = false;
        await startMediaRecorder();
        return;
      }
      timerRef.current = setTimeout(() => stopRecording(), RECORDING_LIMIT_MS);
      return;
    }

    // ── Fallback path: MediaRecorder (Firefox / Safari) ──────────────────────
    await startMediaRecorder();
  }, [applyStatus, spawnRecognition, startMediaRecorder, stopRecording]);

  /**
   * Web Speech API path: called after recognition.stop() fires onend.
   * Sends the already-assembled transcript directly to /reply-text.
   */
  const handleSpeechEnd = useCallback(async () => {
    if (!isMounted.current) return;
    clearTimeout(timerRef.current);
    const transcript = finalTextRef.current.trim();
    finalTextRef.current = '';
    // Clear intent here, not when the next turn starts: the reset in
    // startRecording lands after an await, and any auto-end arriving before it
    // would read a stale `true` and submit the next answer the moment the
    // candidate pauses.
    stopIntentRef.current = false;
    faultCountRef.current = 0;
    setLiveTranscript('');

    if (!transcript) {
      applyStatus('idle');
      setAudioStatus('Nothing was heard. Try speaking a little louder.');
      return;
    }

    applyStatus('processing');
    setAudioStatus('Analysing your answer…');

    try {
      const body = { transcript };
      // Read through the ref: this callback can outlive the render it was
      // created in, and the committed editor content is what must be sent.
      const snapshot = codeRef.current;
      if (snapshot.trim() && snapshot !== DEFAULT_CODE) body.code = snapshot;

      const { data } = await api.post(`/interviews/${id}/reply-text`, body);
      if (!isMounted.current) return;

      setMessages(prev => [...prev, {
        role: 'CANDIDATE',
        text: data.transcript || transcript,
      }]);

      if (data.action === 'end') {
        setMessages(prev => [...prev, { role: 'AI', text: 'That wraps up the interview. Generating your report…' }]);
        setEnded(true);
        applyStatus('idle');
        setAudioStatus('');
        setTimeout(() => navigate(`/report/${id}`, { replace: true }), 1800);
      } else {
        setMessages(prev => [...prev, { role: 'AI', text: data.aiText }]);
        playAudio(data.audioBase64, data.audioMimeType, data.aiText, () => startRecordingRef.current?.());
      }
    } catch (err) {
      if (!isMounted.current) return;
      applyStatus('idle');
      setAudioStatus(errorMessage(err, 'Could not process that answer. Please try again.'));
    }
  }, [id, navigate, playAudio, applyStatus]);

  /** MediaRecorder fallback path: fires after recorder.stop() */
  const handleStop = useCallback(async (mimeType = 'audio/webm') => {
    if (!isMounted.current) return;
    clearTimeout(timerRef.current);
    const chunks = audioChunksRef.current;
    if (!chunks.length) {
      applyStatus('idle');
      setAudioStatus('Nothing was recorded. Try holding the mic a little longer.');
      return;
    }

    applyStatus('processing');
    setAudioStatus('Analysing your answer…');

    const container = mimeType.split(';')[0];
    const ext = container.includes('mp4') ? 'm4a' : container.includes('ogg') ? 'ogg' : 'webm';
    const blob = new Blob(chunks, { type: container });
    audioChunksRef.current = [];

    const formData = new FormData();
    formData.append('audio', blob, `recording.${ext}`);
    const snapshot = codeRef.current;
    if (snapshot.trim() && snapshot !== DEFAULT_CODE) formData.append('code', snapshot);

    try {
      // Let the browser set the multipart boundary — hardcoding the header drops it.
      const { data } = await api.post(`/interviews/${id}/reply`, formData);
      if (!isMounted.current) return;

      setMessages(prev => [...prev, {
        role: 'CANDIDATE',
        text: data.transcript || '(no audible answer)',
      }]);

      if (data.action === 'end') {
        setMessages(prev => [...prev, { role: 'AI', text: 'That wraps up the interview. Generating your report…' }]);
        setEnded(true);
        applyStatus('idle');
        setAudioStatus('');
        setTimeout(() => navigate(`/report/${id}`, { replace: true }), 1800);
      } else {
        setMessages(prev => [...prev, { role: 'AI', text: data.aiText }]);
        playAudio(data.audioBase64, data.audioMimeType, data.aiText, () => startRecordingRef.current?.());
      }
    } catch (err) {
      if (!isMounted.current) return;
      applyStatus('idle');
      setAudioStatus(errorMessage(err, 'Could not process that answer. Please try again.'));
    }
  }, [id, navigate, playAudio, applyStatus]);

  // Keep the refs pointing at the latest callbacks. Recognition handlers are
  // created once per instance but must always reach current state.
  useEffect(() => { handleSpeechEndRef.current = handleSpeechEnd; }, [handleSpeechEnd]);
  useEffect(() => { handleStopRef.current = handleStop; }, [handleStop]);
  useEffect(() => { startRecordingRef.current = startRecording; }, [startRecording]);
  useEffect(() => { startMediaRecorderRef.current = startMediaRecorder; }, [startMediaRecorder]);

  const forceFinish = async () => {
    setShowFinishConfirm(false);
    try {
      // The candidate confirmed they are done, so proctoring stands down now.
      // Otherwise stopping the screen share during the /finish request reads as
      // a violation and swaps the report for the security setup screen.
      setEnded(true);

      // Tear the mic down first: a recognition restart landing mid-finish would
      // reopen it behind the report screen.
      clearTimeout(timerRef.current);
      stopIntentRef.current = true;
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
        recognitionRef.current = null;
      }
      const rec = mediaRecorderRef.current;
      if (rec?.state === 'recording') {
        rec.onstop = null;
        rec.stop();
        rec.stream.getTracks().forEach(t => t.stop());
      }
      mediaRecorderRef.current = null;
      setLiveTranscript('');

      applyStatus('processing');
      setAudioStatus('Generating your report…');
      await api.post(`/interviews/${id}/finish`);
      navigate(`/report/${id}`, { replace: true });
    } catch (err) {
      // The mic and proctoring are already torn down, so there is no interview
      // left to return to — surface the failure on the completion screen with a
      // working link to the report rather than pretending the turn can resume.
      applyStatus('idle');
      setAudioStatus(errorMessage(err, 'Could not generate the report. Open it from the button below or your dashboard.'));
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
        language: derivedLanguage,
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
        language: derivedLanguage,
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
      playAudio(data.audioBase64, data.audioMimeType, data.question, () => startRecordingRef.current?.());
    } catch (err) {
      setCodingError(errorMessage(err, 'Could not get a follow-up question.'));
    } finally {
      setCodingLoading(false);
    }
  };

  const isRecording = status === 'recording';
  const isProcessing = status === 'processing';
  const isSpeaking = status === 'speaking';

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

  if (joinable === 'checking') {
    return (
      <div className="loading-center">
        <div className="spinner" />
      </div>
    );
  }

  if (joinable === 'error') {
    return (
      <div className="loading-center">
        <p style={{ color: 'var(--danger, #EF4444)' }}>{loadError}</p>
        <button className="btn btn-primary btn-sm" onClick={() => navigate('/dashboard')}>
          Back to dashboard
        </button>
      </div>
    );
  }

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
    <ProctoringWrapper interviewId={id} ended={ended} onReady={() => setProctoringReady(true)}>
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

          {/* Duration Timer — shown only in scheduled interview mode */}
          {timeRemaining !== null && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '4px 14px',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${timeRemaining <= 120 ? '#ef4444' : timeRemaining <= 300 ? '#f59e0b' : 'var(--border-accent)'}`,
              background: timeRemaining <= 120 ? 'rgba(239,68,68,0.1)' : timeRemaining <= 300 ? 'rgba(245,158,11,0.1)' : 'rgba(108,99,255,0.08)',
              color: timeRemaining <= 120 ? '#ef4444' : timeRemaining <= 300 ? '#f59e0b' : 'var(--accent-secondary)',
              fontWeight: 700, fontSize: '0.85rem', fontVariantNumeric: 'tabular-nums',
            }}>
              <Clock size={14} />
              {timeRemaining <= 0
                ? '⏱ TIME UP'
                : `${String(Math.floor(timeRemaining / 60)).padStart(2, '0')}:${String(timeRemaining % 60).padStart(2, '0')}`
              }
            </div>
          )}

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
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{derivedLanguage}</span>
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
                defaultLanguage={derivedLanguage.toLowerCase()}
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

              {/* Live transcript preview while using Web Speech API */}
              {isRecording && liveTranscript && (
                <div className="live-transcript" aria-live="polite">
                  <span className="live-transcript-label">Live transcript:</span>
                  <p>{liveTranscript}</p>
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
                  <button className="btn btn-primary btn-sm" onClick={() => navigate(`/report/${id}`, { replace: true })}>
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
