import { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { AuthContext } from './authStore';

/** Read the payload of a JWT without verifying it (the API does that). */
function decode(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const payload = token ? decode(token) : null;
    if (token && !payload) localStorage.removeItem('token');
    if (payload) setUser(payload);
    setLoading(false);
  }, []);

  /** Persist a token we already hold (OAuth redirect, login, register). */
  const adoptToken = useCallback((token) => {
    const payload = decode(token);
    if (!payload) return false;
    localStorage.setItem('token', token);
    setUser(payload);
    return true;
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const { data } = await api.post('/auth/login', { email, password });
    if (!adoptToken(data.token)) throw new Error('Received an invalid session token');
    return data.user;
  }, [adoptToken]);

  // Registration returns a token too, so a new user lands signed in.
  const register = useCallback(async ({ name, email, password }) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    if (!adoptToken(data.token)) throw new Error('Received an invalid session token');
    return data.user;
  }, [adoptToken]);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch (err) {
      console.error('Logout error', err);
    } finally {
      localStorage.removeItem('token');
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, adoptToken }}>
      {children}
    </AuthContext.Provider>
  );
}
