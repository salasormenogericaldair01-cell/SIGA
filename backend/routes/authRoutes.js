// Rutas 1 — Salud pública (/api/health) y Autenticación (/api/auth) con límite anti-fuerza bruta.
const express = require('express');
const { createHash } = require('node:crypto');
const { rateLimit, ipKeyGenerator, MemoryStore } = require('express-rate-limit');
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');

const loginWindowMs = 15 * 60 * 1000;
const limitedMessage = { message: 'Demasiados intentos. Inténtalo más tarde' };

function loginKey(req) {
  const email = authController.emailSchema.safeParse(req.body?.email);
  if (email.success) {
    return `account:${createHash('sha256').update(email.data).digest('hex')}`;
  }
  return `ip:${ipKeyGenerator(req.ip)}`;
}

function notFailedLogin(_req, res) {
  return res.statusCode < 400 || res.statusCode === 429 || res.statusCode >= 500;
}

function rejectLimited(property) {
  return (req, res) => {
    const resetTime = req[property]?.resetTime;
    const seconds = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000)) : loginWindowMs / 1000;
    res.set('Retry-After', String(seconds));
    return res.status(429).json(limitedMessage);
  };
}

// Fábrica para que cada instancia de la app (incluidos los tests) tenga su propio MemoryStore limpio.
function createAuthRoutes() {
  const router = express.Router();

  router.get('/health', authController.health);

  const auth = express.Router();
  auth.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const loginIpLimiter = rateLimit({
    windowMs: loginWindowMs,
    limit: 30,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    store: new MemoryStore(),
    requestPropertyName: 'loginIpLimit',
    skipSuccessfulRequests: true,
    requestWasSuccessful: notFailedLogin,
    standardHeaders: false,
    legacyHeaders: false,
    handler: rejectLimited('loginIpLimit'),
  });

  const loginAccountLimiter = rateLimit({
    windowMs: loginWindowMs,
    limit: 5,
    keyGenerator: loginKey,
    store: new MemoryStore(),
    requestPropertyName: 'loginAccountLimit',
    skipSuccessfulRequests: true,
    requestWasSuccessful: notFailedLogin,
    standardHeaders: false,
    legacyHeaders: false,
    handler: rejectLimited('loginAccountLimit'),
  });

  const changePasswordLimiter = rateLimit({
    windowMs: loginWindowMs,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: limitedMessage,
  });

  auth.post('/login', loginIpLimiter, loginAccountLimiter, authController.login);
  auth.get('/me', authenticate, authController.me);
  auth.patch('/me', authenticate, authController.updateProfile);
  auth.post('/change-password', authenticate, changePasswordLimiter, authController.changePassword);

  router.use('/auth', auth);
  return router;
}

module.exports = createAuthRoutes;
