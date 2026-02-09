import express from 'express';
import passport from 'passport';
import jwt from 'jsonwebtoken';
import {registerController, loginController} from './auth.controller.js';

const router = express.Router();

// LOCAL AUTH STRATEGY
router.post('/register', registerController);
router.post('/login', loginController);

// GOOGLE OAUTH STRATEGY
router.get(
  '/google',
  passport.authenticate('google', {
    scope: ['profile', 'email'],
  })
);
router.get(
  '/google/callback',
  passport.authenticate('google', { session: false }),
  (req, res) => {
    issueJwtAndRedirect(req, res);
  }
);

// GITHUB OAUTH STRATEGY
router.get(
  '/github',
  passport.authenticate('github', {
    scope: ['user:email'],
  })
);

router.get(
  '/github/callback',
  passport.authenticate('github', { session: false }),
  (req, res) => {
    issueJwtAndRedirect(req, res);
  }
);

function issueJwtAndRedirect(req, res) {
  const token = jwt.sign(
    {
      userId: req.user.id,
      role: req.user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: '30m' }
  );

  // HttpOnly Cookie
  res.cookie('access_token', token, {
    httpOnly: true,
    secure: false, // true in production (HTTPS)
    sameSite: 'lax',
    maxAge: 30 * 60 * 1000,
  });

  // Redirect to frontend
  res.redirect('http://localhost:3000/oauth-success');
}


export default router;