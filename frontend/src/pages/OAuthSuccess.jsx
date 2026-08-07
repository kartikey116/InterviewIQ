import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authStore';

/**
 * Landing point for the OAuth redirect. The API appends the JWT as a URL
 * fragment (`#token=...`), which never reaches the server or a referrer
 * header. Store it, wipe it from the address bar, then continue.
 */
export default function OAuthSuccess() {
  const navigate = useNavigate();
  const { adoptToken } = useAuth();

  // Derived from the URL during render, so there is no setState-in-effect.
  const { error, token } = useMemo(() => {
    const failure = new URLSearchParams(window.location.search).get('error');
    if (failure) return { error: failure, token: null };

    const t = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
    return t
      ? { error: '', token: t }
      : { error: 'Sign-in did not complete. Please try again.', token: null };
  }, []);

  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => navigate('/login', { replace: true }), 2500);
      return () => clearTimeout(timer);
    }

    const ok = adoptToken(token);
    window.history.replaceState({}, '', '/oauth-success');
    navigate(ok ? '/dashboard' : '/login', { replace: true });
  }, [error, token, adoptToken, navigate]);

  return (
    <div className="page-center">
      {error ? (
        <>
          <p className="error-text">{error}</p>
          <p className="muted">Taking you back to sign-in…</p>
        </>
      ) : (
        <>
          <div className="spinner" />
          <p className="muted">Signing you in…</p>
        </>
      )}
    </div>
  );
}
