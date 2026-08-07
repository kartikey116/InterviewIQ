import express from 'express';
import passport from 'passport';
import authMiddleware from '../middleware/auth.middleware.js';
import service from './auth.service.js';
import {
  registerController,
  loginController,
  meController,
  refreshTokenController,
  logoutController
} from './auth.controller.js';

const router = express.Router();
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

/** Is this OAuth provider actually configured? */
const configured = {
  google: () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  github: () => Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
};

/** 501 rather than a stack trace when a provider's credentials are missing. */
const requireProvider = name => (_req, res, next) => {
  if (!configured[name]()) {
    return res.redirect(`${CLIENT_URL}/oauth-success?error=${encodeURIComponent(`${name} sign-in is not configured on this server`)}`);
  }
  next();
};

/**
 * Hand the JWT to the SPA via the redirect URL. The frontend stores it in
 * localStorage (matching the Authorization-header flow the API expects) and
 * immediately strips it from the address bar.
 */
function issueJwtAndRedirect(req, res) {
  try {
    const token = service.signToken(req.user);
    res.redirect(`${CLIENT_URL}/oauth-success#token=${encodeURIComponent(token)}`);
  } catch (err) {
    console.error('OAuth token issue failed:', err);
    res.redirect(`${CLIENT_URL}/oauth-success?error=${encodeURIComponent('Sign-in failed. Please try again.')}`);
  }
}

const oauthFailure = `${CLIENT_URL}/oauth-success?error=${encodeURIComponent('Sign-in was cancelled or failed')}`;

// ── Local auth ────────────────────────────────────────────────────────────
router.post('/register', registerController);
router.post('/login', loginController);
router.post('/refresh', refreshTokenController);
router.post('/logout', logoutController);
router.get('/me', authMiddleware(), meController);

// ── Google OAuth ──────────────────────────────────────────────────────────
router.get('/google', requireProvider('google'), (req, res, next) =>
  passport.authenticate('google', { scope: ['profile', 'email'], session: false })(req, res, next)
);
router.get(
  '/google/callback',
  requireProvider('google'),
  (req, res, next) =>
    passport.authenticate('google', { session: false, failureRedirect: oauthFailure })(req, res, next),
  issueJwtAndRedirect
);

// ── GitHub OAuth ──────────────────────────────────────────────────────────
router.get('/github', requireProvider('github'), (req, res, next) =>
  passport.authenticate('github', { scope: ['user:email'], session: false })(req, res, next)
);
router.get(
  '/github/callback',
  requireProvider('github'),
  (req, res, next) =>
    passport.authenticate('github', { session: false, failureRedirect: oauthFailure })(req, res, next),
  issueJwtAndRedirect
);

export default router;
