import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import * as faceapi from 'face-api.js';
import { Eye, EyeOff } from 'lucide-react';
import api from '../api';
import './ProctoringWrapper.css';

export default function ProctoringWrapper({ interviewId, children, onReady }) {
  const [hasScreenShare, setHasScreenShare] = useState(false);
  const [terminated, setTerminated] = useState(false);
  const [warnings, setWarnings] = useState([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [isPipHidden, setIsPipHidden] = useState(false);

  const videoRef = useRef(null);
  const screenStreamRef = useRef(null);
  const camStreamRef = useRef(null);
  const faceMisses = useRef(0);
  const faceMultiples = useRef(0);
  const navigate = useNavigate();

  // 1. Report Violation
  const reportViolation = useCallback(async (type, description) => {
    if (terminated) return;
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

  // 3. Setup Screen Share & Camera
  const startProctoring = async () => {
    try {
      // Request screen share (MANDATORY)
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screenStream;
      
      screenStream.getVideoTracks()[0].onended = () => {
        reportViolation('SCREEN_SHARE_STOPPED', 'Screen sharing was stopped');
        setHasScreenShare(false);
      };

      // Request webcam for face tracking
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        camStreamRef.current = camStream;
        if (videoRef.current) {
          videoRef.current.srcObject = camStream;
        }
      } catch {
        reportViolation('CAMERA_DISABLED', 'Camera access was denied or failed');
        alert("Please enable your camera for AI proctoring.");
      }

      // Force fullscreen
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // May fail if not triggered directly by user gesture, though clicking 'start' should be one.
      }

      setHasScreenShare(true);
      if (onReady) onReady();
    } catch {
      alert("You must allow screen sharing to begin the interview.");
    }
  };

  // 4. Attach camera stream to new video element when hasScreenShare becomes true
  useEffect(() => {
    if (hasScreenShare && videoRef.current && camStreamRef.current) {
      videoRef.current.srcObject = camStreamRef.current;
    }
  }, [hasScreenShare]);

  // 5. Face Detection Loop
  useEffect(() => {
    if (!modelsLoaded || !hasScreenShare || terminated) return;
    
    const interval = setInterval(async () => {
      if (videoRef.current && videoRef.current.readyState === 4) {
        // Lower threshold to 0.3 (default 0.5) to be more lenient with lighting/angles
        const options = new faceapi.TinyFaceDetectorOptions({ scoreThreshold: 0.3 });
        const detections = await faceapi.detectAllFaces(videoRef.current, options);
        
        if (detections.length === 0) {
          faceMisses.current += 1;
          faceMultiples.current = 0;
          // Only report if face is missing for 3 consecutive checks (15 seconds)
          if (faceMisses.current >= 3) {
            reportViolation('NO_FACE_DETECTED', 'No face was detected in the camera for a prolonged period');
            faceMisses.current = 0; // Reset after reporting
          }
        } else if (detections.length > 1) {
          faceMultiples.current += 1;
          faceMisses.current = 0;
          // Report if multiple faces detected 2 times consecutively
          if (faceMultiples.current >= 2) {
            reportViolation('MULTIPLE_FACES_DETECTED', 'Multiple faces detected in the camera');
            faceMultiples.current = 0; // Reset
          }
        } else {
          // Exactly 1 face detected, reset both counters
          faceMisses.current = 0;
          faceMultiples.current = 0;
        }
      }
    }, 5000); // Check every 5 seconds

    return () => clearInterval(interval);
  }, [modelsLoaded, hasScreenShare, terminated, reportViolation]);

  // 5. Global Event Listeners (Tab Switch, Fullscreen, Copy/Paste)
  useEffect(() => {
    if (!hasScreenShare || terminated) return;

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
  }, [hasScreenShare, terminated, reportViolation]);

  // 6. Exit fullscreen and stop media on unmount or termination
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

    if (terminated) {
      cleanupMedia();
    }
    return cleanupMedia;
  }, [terminated]);

  if (terminated) {
    return (
      <div className="proctoring-terminated">
        <h1> Interview Terminated</h1>
        <p>Your interview has been forcefully terminated due to repeated security violations.</p>
        <button className="btn-primary" onClick={() => navigate('/dashboard')}>Return to Dashboard</button>
      </div>
    );
  }

  if (!hasScreenShare) {
    return (
      <div className="proctoring-setup">
        <div className="proctoring-setup-card">
          <h2>Security Setup Required</h2>
          <p>This interview is strictly proctored.</p>
          <ul className="proctoring-rules">
            <li>Your screen must be shared at all times.</li>
            <li>You must remain in fullscreen mode.</li>
            <li>Switching tabs or windows is forbidden.</li>
            <li>Copying and pasting is disabled.</li>
            <li>Your camera is monitored by AI to ensure you are alone.</li>
          </ul>
          <p className="proctoring-warning-text">You will be terminated after 3 violations.</p>
          <button className="btn-primary start-proctoring-btn" onClick={startProctoring} disabled={!modelsLoaded}>
            {modelsLoaded ? 'Start Screen Share & Begin' : 'Loading AI Models...'}
          </button>
        </div>
        <video ref={videoRef} autoPlay muted playsInline style={{ display: 'none' }} />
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
