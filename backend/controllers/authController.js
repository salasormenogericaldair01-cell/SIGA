// Controlador 1 — Autenticación y estado: salud pública, login JWT, perfil y cambio de contraseña.
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { env } = require('../db');
const { sequelize, User, Student } = require('../models');
const { publicUser, publicUserAttributes } = require('../middleware/auth');

// Validadores reutilizables para correo, contraseña segura (máx. 72 bytes UTF-8 por bcrypt) y nombres.
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const passwordSchema = z.string().min(12).refine(
  (password) => Buffer.byteLength(password, 'utf8') <= 72,
  'La contraseña no puede superar 72 bytes UTF-8',
);
const loginPasswordSchema = z.string().min(1).refine(
  (password) => Buffer.byteLength(password, 'utf8') <= 72,
  'La contraseña no puede superar 72 bytes UTF-8',
);
const profileNameSchema = z.string().trim().min(1).max(100);

const loginSchema = z.strictObject({
  email: emailSchema,
  password: loginPasswordSchema,
});

const changePasswordSchema = z.strictObject({
  currentPassword: loginPasswordSchema,
  newPassword: passwordSchema,
});

const updateProfileSchema = z.strictObject({
  firstName: profileNameSchema,
  lastName: profileNameSchema,
}).partial().refine((value) => Object.keys(value).length > 0);

// Endpoint público de salud (GET /api/health): confirma que el servidor está activo.
function health(req, res) {
  const candidate = [process.env.BUILD_SHA, process.env.RENDER_GIT_COMMIT]
    .find((value) => typeof value === 'string' && /^[0-9a-f]{7,40}$/i.test(value));
  res.status(200).json({
    status: 'ok',
    service: 'sistema-gestion-academica-api',
    version: candidate ? candidate.slice(0, 8).toLowerCase() : 'unknown',
  });
}

// Inicia sesión comparando bcrypt y devuelve el usuario seguro + token JWT firmado con tokenVersion.
async function login(req, res) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Datos inválidos' });

  const user = await User.findOne({ where: { email: parsed.data.email } });
  if (!user || !user.isActive || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return res.status(401).json({ message: 'Credenciales inválidas' });
  }

  const token = jwt.sign({ tokenVersion: user.tokenVersion }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: user.id,
    expiresIn: env.JWT_EXPIRES_IN,
  });

  return res.json({ user: publicUser(user), token });
}

// Devuelve los datos del usuario conectado actualmente (GET /api/auth/me).
function me(req, res) {
  return res.json({ user: req.user });
}

// Actualiza nombre/apellido propios y los sincroniza con la ficha Student si existe vínculo.
async function updateProfile(req, res) {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Datos inválidos' });

  try {
    const user = await sequelize.transaction(async (transaction) => {
      const [affectedCount] = await User.update(parsed.data, {
        where: { id: req.user.id, isActive: true, tokenVersion: req.tokenVersion },
        transaction,
      });
      if (affectedCount !== 1) {
        throw Object.assign(new Error('missing'), { code: 'P2025' });
      }
      if (parsed.data.firstName !== undefined || parsed.data.lastName !== undefined) {
        await Student.update(
          {
            ...(parsed.data.firstName !== undefined ? { firstName: parsed.data.firstName } : {}),
            ...(parsed.data.lastName !== undefined ? { lastName: parsed.data.lastName } : {}),
          },
          { where: { userId: req.user.id }, transaction },
        );
      }
      return User.findByPk(req.user.id, { attributes: publicUserAttributes, raw: true, transaction });
    });
    return res.json({ user });
  } catch (error) {
    if (error.code === 'P2025') return res.status(401).json({ message: 'No autorizado' });
    throw error;
  }
}

// Cambia la contraseña e incrementa tokenVersion atómicamente para cerrar sesiones previas.
async function changePassword(req, res) {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Datos inválidos' });

  const current = await User.findByPk(req.user.id, {
    attributes: ['passwordHash', 'tokenVersion', 'isActive'],
    raw: true,
  });
  if (!current || !current.isActive || current.tokenVersion !== req.tokenVersion) {
    return res.status(401).json({ message: 'No autorizado' });
  }
  if (!(await bcrypt.compare(parsed.data.currentPassword, current.passwordHash))) {
    return res.status(400).json({ message: 'La contraseña actual es incorrecta' });
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, env.BCRYPT_ROUNDS);
  const [affectedCount] = await User.update(
    { passwordHash, tokenVersion: req.tokenVersion + 1 },
    {
      where: {
        id: req.user.id,
        isActive: true,
        passwordHash: current.passwordHash,
        tokenVersion: req.tokenVersion,
      },
    },
  );
  if (affectedCount !== 1) return res.status(401).json({ message: 'No autorizado' });
  return res.json({ message: 'Contraseña actualizada. Inicia sesión nuevamente.' });
}

module.exports = {
  emailSchema,
  passwordSchema,
  profileNameSchema,
  health,
  login,
  me,
  updateProfile,
  changePassword,
};
