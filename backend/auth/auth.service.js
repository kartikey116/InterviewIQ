import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Provider } from '@prisma/client';
import { prisma } from '../config/prisma.js';

const TOKEN_TTL = process.env.JWT_EXPIRES_IN || '7d';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const badRequest = msg => Object.assign(new Error(msg), { status: 400 });
const unauthorized = msg => Object.assign(new Error(msg), { status: 401 });

/** Public shape of a user — never includes the password hash. */
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });

export function generateTokens(user) {
  const secret = process.env.JWT_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET || secret;
  const accessTtl = process.env.JWT_EXPIRES_IN || '15m';
  const refreshTtl = process.env.JWT_REFRESH_EXPIRES_IN || '7d';

  if (!secret) throw new Error('JWT_SECRET is not set. Add it to backend/.env and restart the server.');
  
  const payload = { userId: user.id, role: user.role, name: user.name, email: user.email };
  
  const accessToken = jwt.sign(payload, secret, { expiresIn: accessTtl });
  const refreshToken = jwt.sign({ userId: user.id }, refreshSecret, { expiresIn: refreshTtl });
  
  return { accessToken, refreshToken };
}

export async function refreshTokens(token) {
  if (!token) throw unauthorized('Refresh token is missing');
  
  const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  try {
    const decoded = jwt.verify(token, refreshSecret);
    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    
    if (!user) throw unauthorized('User not found');
    
    return generateTokens(user);
  } catch (err) {
    throw unauthorized('Invalid or expired refresh token');
  }
}

const register = async ({ name, email, password }) => {
  name = typeof name === 'string' ? name.trim() : '';
  email = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!name || !email || !password) throw badRequest('Name, email, and password are required');
  if (name.length > 80) throw badRequest('Name is too long');
  if (!EMAIL_RE.test(email)) throw badRequest('Please enter a valid email address');
  if (password.length < 8) throw badRequest('Password must be at least 8 characters long');
  if (password.length > 200) throw badRequest('Password is too long');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    // An OAuth-created account has no password: let them claim it with one
    // instead of dead-ending on "email already exists".
    if (!existing.password) {
      const user = await prisma.user.update({
        where: { id: existing.id },
        data: {
          name: existing.name || name,
          password: await bcrypt.hash(password, 12),
          accounts: {
            connectOrCreate: {
              where: { provider_providerAccountId: { provider: Provider.LOCAL, providerAccountId: email } },
              create: { provider: Provider.LOCAL, providerAccountId: email },
            },
          },
        },
      });
      return { user: publicUser(user), ...generateTokens(user) };
    }
    throw badRequest('An account with this email already exists');
  }

  const user = await prisma.user.create({
    data: {
      name,
      email,
      password: await bcrypt.hash(password, 12),
      accounts: { create: { provider: Provider.LOCAL, providerAccountId: email } },
    },
  });

  return { user: publicUser(user), ...generateTokens(user) };
};

const login = async ({ email, password }) => {
  email = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!email || !password) throw badRequest('Email and password are required');

  const user = await prisma.user.findUnique({ where: { email } });

  // Same message for unknown email and wrong password so the endpoint can't be
  // used to enumerate registered accounts.
  if (!user) throw unauthorized('Invalid email or password');
  if (!user.password) {
    throw unauthorized('This account was created with Google or GitHub. Sign in with that provider instead.');
  }

  const match = await bcrypt.compare(password, user.password);
  if (!match) throw unauthorized('Invalid email or password');

  return { user: publicUser(user), ...generateTokens(user) };
};

/**
 * Find or create the user behind an OAuth profile, linking the provider
 * account to an existing user when the verified email already exists.
 */
export async function findOrCreateOAuthUser({ provider, providerAccountId, email, name }) {
  const account = await prisma.account.findUnique({
    where: { provider_providerAccountId: { provider, providerAccountId } },
    include: { user: true },
  });
  if (account?.user) return account.user;

  if (email) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      await prisma.account.create({ data: { userId: existing.id, provider, providerAccountId } });
      if (!existing.name && name) {
        return prisma.user.update({ where: { id: existing.id }, data: { name } });
      }
      return existing;
    }
  }

  return prisma.user.create({
    data: {
      name: name || 'Candidate',
      email: email || null,
      accounts: { create: { provider, providerAccountId } },
    },
  });
}

const getProfile = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, name: true, email: true, role: true, createdAt: true,
      _count: { select: { interviews: true } },
    },
  });
  if (!user) throw Object.assign(new Error('User not found'), { status: 404 });

  const { _count, ...rest } = user;
  return { ...rest, interviewCount: _count.interviews };
};

export default { register, login, getProfile, generateTokens, refreshTokens, findOrCreateOAuthUser };
