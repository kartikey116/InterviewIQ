import service from './auth.service.js';

const fail = (res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) console.error(`${label} error:`, error);
  res.status(status).json({ error: error.message });
};

const setRefreshTokenCookie = (res, refreshToken) => {
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
};

export const registerController = async (req, res) => {
  try {
    const { user, accessToken, refreshToken } = await service.register(req.body);
    setRefreshTokenCookie(res, refreshToken);
    res.status(201).json({ user, token: accessToken });
  } catch (error) {
    fail(res, error, 'register');
  }
};

export const loginController = async (req, res) => {
  try {
    const { user, accessToken, refreshToken } = await service.login(req.body);
    setRefreshTokenCookie(res, refreshToken);
    res.status(200).json({ user, token: accessToken });
  } catch (error) {
    fail(res, error, 'login');
  }
};

export const meController = async (req, res) => {
  try {
    res.json(await service.getProfile(req.user.userId));
  } catch (error) {
    fail(res, error, 'me');
  }
};

export const refreshTokenController = async (req, res) => {
  try {
    const token = req.cookies.refreshToken;
    const { accessToken, refreshToken } = await service.refreshTokens(token);
    setRefreshTokenCookie(res, refreshToken);
    res.json({ token: accessToken });
  } catch (error) {
    fail(res, error, 'refreshToken');
  }
};

export const logoutController = async (req, res) => {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
  });
  res.json({ message: 'Logged out successfully' });
};
