import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Provider } from '@prisma/client';
import service from '../auth.service.js';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
const CALLBACK_BASE = process.env.OAUTH_CALLBACK_URL || 'http://localhost:5000/api/auth';

// Registering a strategy with undefined credentials throws at import time and
// takes the whole server down, so only wire it up when it is configured.
if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
        callbackURL: `${CALLBACK_BASE}/google/callback`,
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const email = profile.emails?.[0]?.value?.toLowerCase() || null;
          const user = await service.findOrCreateOAuthUser({
            provider: Provider.GOOGLE,
            providerAccountId: profile.id,
            email,
            name: profile.displayName,
          });
          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );
} else {
  console.warn('[auth] Google OAuth disabled: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set');
}
