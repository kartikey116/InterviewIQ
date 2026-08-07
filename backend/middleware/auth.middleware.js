import jwt from 'jsonwebtoken';

/**
 * Verify the bearer token and attach the decoded payload to req.user.
 * @param {string[]} roles - when non-empty, the token's role must be included
 */
const authMiddleware = (roles = []) => {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (!token || scheme.toLowerCase() !== 'bearer') {
      return res.status(401).json({ error: 'Not signed in' });
    }

    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET is not set — cannot verify tokens');
      return res.status(500).json({ error: 'Server auth is misconfigured' });
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      if (roles.length && !roles.includes(decoded.role)) {
        return res.status(403).json({ error: 'You do not have permission to do that' });
      }

      req.user = decoded;
      next();
    } catch (err) {
      // Distinguish expiry so the client can prompt a fresh sign-in.
      const expired = err.name === 'TokenExpiredError';
      return res.status(401).json({
        error: expired ? 'Your session has expired. Please sign in again.' : 'Invalid session token',
        code: expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
      });
    }
  };
};

export default authMiddleware;
