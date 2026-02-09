import passport from 'passport';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { prisma } from '../../config/prisma.js';
import { Provider } from '@prisma/client';

passport.use(
  new GitHubStrategy(
    {
      clientID: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      callbackURL: `${process.env.OAUTH_CALLBACK_URL}/github/callback`,
    },
    async (_accessToken, _refreshToken, profile, done) => {
      try {
        const email = profile.emails[0].value;

        let user = await prisma.user.findUnique({
          where: { email },
        });

        if (!user) {
          user = await prisma.user.create({
            data: {
              name: profile.username,
              email,
              accounts: {
                create: {
                  provider: Provider.GITHUB,
                  providerAccountId: profile.id,
                },
              },
            },
          });
        }

        return done(null, user);
      } catch (err) {
        done(err);
      }
    }
  )
);
