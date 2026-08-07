import { createContext, useContext } from 'react';

/**
 * The context and its hook live here rather than beside <AuthProvider> so that
 * AuthContext.jsx exports a component and nothing else — mixing component and
 * non-component exports in one file breaks Vite's fast refresh.
 *
 * The filename is deliberately distinct from AuthContext.jsx: on
 * case-insensitive filesystems (Windows, macOS) `authContext.js` would collide
 * with it and the bundler resolves the wrong module.
 */
export const AuthContext = createContext(null);

/** Access the signed-in user and the auth actions. */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an <AuthProvider>');
  return ctx;
}
