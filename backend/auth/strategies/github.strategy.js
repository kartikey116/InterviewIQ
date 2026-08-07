import passport from 'passport';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { Provider } from '@prisma/client';
import service from '../auth.service.js';

const { GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET } = process.env;
const CALLBACK_BASE = process.env.OAUTH_CALLBACK_URL || 'http://localhost:5000/api/auth';

if (GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET) {
  passport.use(
    new GitHubStrategy(
      {
        clientID: GITHUB_CLIENT_ID,
        clientSecret: GITHUB_CLIENT_SECRET,
        callbackURL: `${CALLBACK_BASE}/github/callback`,
        scope: ['user:email'],
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          // GitHub omits the email when the user keeps it private, so this can
          // legitimately be null — findOrCreateOAuthUser handles that.
          const email = profile.emails?.[0]?.value?.toLowerCase() || null;
          const user = await service.findOrCreateOAuthUser({
            provider: Provider.GITHUB,
            providerAccountId: String(profile.id),
            email,
            name: profile.displayName || profile.username,
          });
          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );
} else {
  console.warn('[auth] GitHub OAuth disabled: GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET not set');
}
