import axios from 'axios';

// Configurable so a deployed build can point at a real API host.
export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  // A single interview turn chains transcription -> reasoning -> speech, which
  // can legitimately take well over a minute on the slower models.
  timeout: 180_000,
});

// Inject JWT token on every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// If 401, attempt to refresh token
api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const originalRequest = err.config;

    if (err.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise(function(resolve, reject) {
          failedQueue.push({ resolve, reject });
        }).then(token => {
          originalRequest.headers.Authorization = 'Bearer ' + token;
          return api(originalRequest);
        }).catch(err => {
          return Promise.reject(err);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { data } = await api.post('/auth/refresh');
        const newToken = data.token;
        localStorage.setItem('token', newToken);
        
        api.defaults.headers.common['Authorization'] = 'Bearer ' + newToken;
        originalRequest.headers.Authorization = 'Bearer ' + newToken;
        
        processQueue(null, newToken);
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        localStorage.removeItem('token');
        window.location.href = '/login';
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(err);
  }
);

/** Pull a human-readable message out of an axios error. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.error || err?.message || fallback;
}

// ── Scheduled Interview API Helpers ─────────────────────────────────────────

/**
 * Create a scheduled interview. Accepts FormData (resume file + text fields).
 * @param {FormData} formData
 */
export function scheduleInterview(formData) {
  return api.post('/scheduled', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    // AI pipeline (extract + parse + question bank) can take up to 60s
    timeout: 90_000,
  });
}

/** List the current user's scheduled interviews. */
export const getScheduledInterviews = () => api.get('/scheduled');

/** Get one scheduled interview by id. */
export const getScheduledInterview = (id) => api.get(`/scheduled/${id}`);

/** Cancel a scheduled interview. */
export const cancelScheduledInterview = (id) => api.delete(`/scheduled/${id}`);

/**
 * Activate a scheduled interview (user clicks "Join").
 * Returns { interview, question, scheduledInterview }.
 */
export const activateScheduledInterview = (id) => api.post(`/scheduled/${id}/activate`);

// ── WebSocket Utility ────────────────────────────────────────────────────────

const WS_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api')
  .replace(/^http/, 'ws')
  .replace('/api', '');

/**
 * Open an authenticated WebSocket connection to the server.
 * The JWT is passed as a query param since WS handshakes can't carry headers.
 * @param {{ onMessage, onOpen, onClose }} handlers
 * @returns {WebSocket}
 */
export function createWsConnection({ onMessage, onOpen, onClose } = {}) {
  const token = localStorage.getItem('token');
  const ws = new WebSocket(`${WS_BASE}/ws?token=${token}`);
  if (onOpen)    ws.addEventListener('open',    onOpen);
  if (onClose)   ws.addEventListener('close',   onClose);
  if (onMessage) ws.addEventListener('message', (e) => {
    try { onMessage(JSON.parse(e.data)); } catch { /* ignore non-JSON pings */ }
  });
  return ws;
}

export default api;
