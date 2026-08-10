import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import * as faceapi from 'face-api.js';
import { Eye, EyeOff } from 'lucide-react';
import api from '../api';
import './ProctoringWrapper.css';

export default function ProctoringWrapper({ interviewId, children, onReady, ended = false }) {
  const [hasScreenShare, setHasScreenShare] = useState(false);
  const [terminated, setTerminated] = useState(false);
  const [warnings, setWarnings] = useState([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [isPipHidden, setIsPipHidden] = useState(false);

  // Setup screen states
  const [faceVerified, setFaceVerified] = useState(false);
  const [setupMsg, setSetupMsg] = useState('Waiting for camera permission...');
  const [shareError, setShareError] = useState('');

  const videoRef = useRef(null);
  const screenStreamRef = useRef(null);
  const camStreamRef = useRef(null);
  const faceMisses = useRef(0);
  const faceMultiples = useRef(0);
  const navigate = useNavigate();

  // Read by long-lived media callbacks (the screen-share track's onended in
  // particular), which would otherwise close over a stale `ended`.
  const endedRef = useRef(ended);
  useEffect(() => { endedRef.current = ended; }, [ended]);

  // 1. Report Violation
  const reportViolation = useCallback(async (type, description) => {
    if (terminated || endedRef.current) return;
    try {
      const res = await api.post(`/interviews/${interviewId}/proctoring`, { type, description });
      if (res.data.terminated) {
        setTerminated(true);
      } else {
        setWarnings(prev => {
          const newWarnings = [...prev, `${type}: ${description}`];
          return newWarnings.slice(-3); // Keep last 3 warnings visible
        });
        // Auto-dismiss oldest warning after 5s
        setTimeout(() => setWarnings(prev => prev.slice(1)), 5000);
      }
    } catch (err) {
      console.error('Failed to log violation', err);
    }
  }, [terminated, interviewId]);

  // 2. Load Face Models
  useEffect(() => {
    const loadModels = async () => {
      try {
        await faceapi.nets.tinyFaceDetector.loadFromUri('/models');
        setModelsLoaded(true);
      } catch (err) {
        console.error("Failed to load face-api models", err);
        // Even if AI fails, we allow start but fallback to browser security only
        setModelsLoaded(true); 
      }
    };
    loadModels();
  }, []);

  // 3. Request webcam immediately on the setup screen
  useEffect(() => {
    if (modelsLoaded && !hasScreenShare && !camStreamRef.current) {
      navigator.mediaDevices.getUserMedia({ video: true })
        .then(stream => {
          camStreamRef.current = stream;
          if (videoRef.current) videoRef.current.srcObject = stream;
          setSetupMsg('Analysing video feed...');
        })
        .catch(() => {
          setSetupMsg('Camera access denied. Please enable it in browser settings.');
        });
    }
  }, [modelsLoaded, hasScreenShare]);

  // 4. Setup Screen Share & Start Proctoring
  const startProctoring = async () => {
    if (!faceVerified) return;
    setShareError('');
    try {
      // Request screen share (MANDATORY). displaySurface:'monitor' only biases
      // the picker toward the Entire Screen tab — the browser still lets the
      // candidate pick a window or tab, so the real check is on the track below.
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor' },
        audio: false,
        // Chrome-only hints: no "share this tab instead" switcher mid-interview,
        // and keep our own tab out of the picker.
        surfaceSwitching: 'exclude',
        selfBrowserSurface: 'exclude',
        monitorTypeSurfaces: 'include',
      });

      const [videoTrack] = screenStream.getVideoTracks();
      const surface = videoTrack?.getSettings?.().displaySurface;

      // A window or tab share leaves everything outside it unmonitored, which
      // defeats the point. Reject it and make them pick Entire Screen.
      if (surface && surface !== 'monitor') {
        screenStream.getTracks().forEach(t => t.stop());
        setShareError(
          surface === 'browser'
            ? 'You shared a single browser tab. Share your ENTIRE SCREEN to continue — choose the "Entire Screen" tab in the picker.'
            : 'You shared a single window. Share your ENTIRE SCREEN to continue — choose the "Entire Screen" tab in the picker.'
        );
        return;
      }

      screenStreamRef.current = screenStream;

      videoTrack.onended = () => {
        // Our own teardown stops this track on the way to the report page.
        // Reacting to it would flag a violation the candidate never committed
        // and drop them back onto the security setup screen.
        if (endedRef.current) return;
        reportViolation('SCREEN_SHARE_STOPPED', 'Screen sharing was stopped');
        setHasScreenShare(false);
      };

      // Force fullscreen
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // May fail if not triggered directly by user gesture, though clicking 'start' should be one.
      }

      setHasScreenShare(true);
      if (onReady) onReady();
    } catch (err) {
      // Cancelling the picker is a normal "not yet", not an error to shout about.
      setShareError(
        err?.name === 'NotAllowedError'
          ? 'Screen sharing was declined. You must share your entire screen to begin the interview.'
          : 'Could not start screen sharing. Please try again.'
      );
    }
  };

  // Re-attach camera stream to new video element when switching to PIP mode
  useEffect(() => {
    if (hasScreenShare && videoRef.current && camStreamRef.current) {
      videoRef.current.srcObject = camStreamRef.current;
    }
  }, [hasScreenShare]);

  // 5. Face Detection Loop (Runs on both setup and active interview)
  useEffect(() => {
    if (!modelsLoaded || terminated || ended) return;
    
    // Check faster (1s) during setup, slower (5s) during interview
    const checkIntervalMs = hasScreenShare ? 5000 : 1000;

    const interval = setInterval(async () => {
      if (videoRef.current && videoRef.current.readyState === 4) {
        const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.15 });
        const detections = await faceapi.detectAllFaces(videoRef.current, options);
        
        if (detections.length === 0) {
          if (!hasScreenShare) {
            setFaceVerified(false);
            setSetupMsg('No face detected. Please face the camera directly.');
          } else {
            faceMisses.current += 1;
            faceMultiples.current = 0;
            if (faceMisses.current >= 3) {
              reportViolation('NO_FACE_DETECTED', 'No face was detected in the camera for a prolonged period');
              faceMisses.current = 0;
            }
          }
        } else if (detections.length > 1) {
          if (!hasScreenShare) {
            setFaceVerified(false);
            setSetupMsg('Multiple faces detected. Ensure you are alone.');
          } else {
            faceMultiples.current += 1;
            faceMisses.current = 0;
            if (faceMultiples.current >= 2) {
              reportViolation('MULTIPLE_FACES_DETECTED', 'Multiple faces detected in the camera');
              faceMultiples.current = 0;
            }
          }
        } else {
          // Exactly 1 face
          if (!hasScreenShare) {
            setFaceVerified(true);
            setSetupMsg('Face Detected ✅');
          } else {
            faceMisses.current = 0;
            faceMultiples.current = 0;
          }
        }
      }
    }, checkIntervalMs);

    return () => clearInterval(interval);
  }, [modelsLoaded, hasScreenShare, terminated, ended, reportViolation]);

  // 5. Global Event Listeners (Tab Switch, Fullscreen, Copy/Paste)
  useEffect(() => {
    if (!hasScreenShare || terminated || ended) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        reportViolation('TAB_SWITCH', 'Candidate switched to another tab or application');
      }
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        reportViolation('FULLSCREEN_EXIT', 'Candidate exited fullscreen mode');
      }
    };

    const handleCopyPaste = (e) => {
      e.preventDefault();
      reportViolation('COPY_PASTE_ATTEMPT', 'Candidate attempted to copy or paste');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopyPaste);
    document.addEventListener('paste', handleCopyPaste);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopyPaste);
      document.removeEventListener('paste', handleCopyPaste);
    };
  }, [hasScreenShare, terminated, ended, reportViolation]);

  // 6. Exit fullscreen and stop media on unmount, termination, or end
  useEffect(() => {
    const cleanupMedia = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach(track => track.stop());
      }
    };

    if (terminated || ended) {
      cleanupMedia();
    }
    return cleanupMedia;
  }, [terminated, ended]);

  if (terminated && !ended) {
    return (
      <div className="proctoring-terminated">
        <h1> Interview Terminated</h1>
        <p>Your interview has been forcefully terminated due to repeated security violations.</p>
        <button className="btn-primary" onClick={() => navigate('/dashboard')}>Return to Dashboard</button>
      </div>
    );
  }

  // Once the interview is over there is nothing left to proctor. Keep rendering
  // the arena (its completion banner and report link live there) instead of
  // demanding screen share again while we navigate to the report.
  if (!hasScreenShare && !ended) {
    return (
      <div className="proctoring-setup">
        <div className="proctoring-setup-card">
          <h2>Security Setup Required</h2>
          <p>This interview is strictly proctored.</p>
          <ul className="proctoring-rules">
            <li>You must share your <strong>entire screen</strong> — a single window or tab will be rejected.</li>
            <li>Your screen must be shared at all times.</li>
            <li>You must remain in fullscreen mode.</li>
            <li>Switching tabs or windows is forbidden.</li>
            <li>Your camera is monitored by AI to ensure you are alone.</li>
          </ul>

          <div className="proctoring-setup-camera-box">
            <video ref={videoRef} autoPlay muted playsInline className="proctoring-setup-video" />
            <div className={`proctoring-setup-status ${faceVerified ? 'success' : 'error'}`}>
              {setupMsg}
            </div>
          </div>

          {shareError && (
            <div className="proctoring-share-error" role="alert">{shareError}</div>
          )}

          <p className="proctoring-warning-text">You will be terminated after 3 violations.</p>
          <button
            className="btn-primary start-proctoring-btn"
            onClick={startProctoring}
            disabled={!modelsLoaded || !faceVerified}
          >
            {!modelsLoaded ? 'Loading AI Models...' : shareError ? 'Try Again — Share Entire Screen' : 'Start Screen Share & Begin'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="proctoring-wrapper">
      {/* Small webcam preview for candidate peace of mind (optional, but good for UX) */}
      <div className={`proctoring-pip ${isPipHidden ? 'hidden' : ''}`}>
        <video ref={videoRef} autoPlay muted playsInline className="proctoring-webcam" />
        <div className="proctoring-pip-controls">
          <span className="proctoring-status">AI Proctor Active 🟢</span>
          <button className="pip-toggle-btn" onClick={() => setIsPipHidden(true)} title="Hide camera">
            <EyeOff size={14} />
          </button>
        </div>
      </div>
      
      {isPipHidden && (
        <button className="pip-unhide-btn" onClick={() => setIsPipHidden(false)} title="Show camera">
          <Eye size={18} />
        </button>
      )}
      
      <div className="proctoring-warnings-container">
        {warnings.map((w, i) => <div key={i} className="proctoring-alert">⚠️ {w}</div>)}
      </div>

      <div className="proctoring-content">
        {children}
      </div>
    </div>
  );
}
