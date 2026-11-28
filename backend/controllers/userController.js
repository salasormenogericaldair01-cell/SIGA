// Controlador 2 — Cuentas de usuario (solo ADMIN): creación, filtros paginados, edición y estado activo.
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const { z } = require('zod');
const { env } = require('../db');
const { sequelize, User, Student } = require('../models');
const {
  activeFilterSchema,
  adminUser,
  adminUserAttributes,
  isUniqueConstraintError,
  uuidSchema,
} = require('../middleware/auth');
const { emailSchema, passwordSchema, profileNameSchema } = require('./authController');

const createUserSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  firstName: profileNameSchema,
  lastName: profileNameSchema,
  role: z.enum(['ADMIN', 'SECRETARIA', 'DOCENTE', 'ESTUDIANTE']),
});

const updateUserSchema = z.strictObject({
  email: emailSchema.optional(),
  firstName: profileNameSchema.optional(),
  lastName: profileNameSchema.optional(),
}).refine((value) => Object.keys(value).length > 0);

const listUsersSchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  role: z.enum(['ADMIN', 'SECRETARIA', 'DOCENTE', 'ESTUDIANTE']).optional(),
  isActive: activeFilterSchema,
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const statusSchema = z.strictObject({ isActive: z.boolean() });
const idSchema = uuidSchema.transform((id) => id.toLowerCase());

// Crea una cuenta hasheando su clave y sin exponer datos sensibles.
async function create(req, res) {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Datos inválidos' });

  try {
    const { password, ...fields } = parsed.data;
    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
    const created = await User.create({ ...fields, passwordHash });
    const user = await User.findByPk(created.id, { attributes: adminUserAttributes });
    return res.status(201).json({ user: adminUser(user) });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({ message: 'El email ya está registrado' });
    }
    throw error;
  }
}

// Lista cuentas con búsqueda opcional por nombre/apellido/email, rol, estado y paginación.
async function list(req, res) {
  const parsed = listUsersSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Datos inválidos' });

  const { search, role, isActive, page, limit } = parsed.data;
  const where = {
    ...(role ? { role } : {}),
    ...(isActive === undefined ? {} : { isActive }),
    ...(search
      ? { [Op.or]: ['firstName', 'lastName', 'email'].map((field) => ({ [field]: { [Op.iLike]: `%${search}%` } })) }
      : {}),
  };
  const paginated = page !== undefined || limit !== undefined;
  const currentPage = page || 1;
  const pageSize = limit || 20;
  const query = {
    where,
    attributes: adminUserAttributes,
    order: [['createdAt', 'DESC'], ['id', 'ASC']],
    ...(paginated ? { offset: (currentPage - 1) * pageSize, limit: pageSize } : {}),
  };

  if (!paginated) {
    const rows = await User.findAll(query);
    return res.json({ users: rows.map(adminUser) });
  }
  const { count, rows } = await User.findAndCountAll(query);
  return res.json({
    users: rows.map(adminUser),
    pagination: { page: currentPage, limit: pageSize, total: count, totalPages: Math.ceil(count / pageSize) },
  });
}

// Obtiene una cuenta por UUID.
async function get(req, res) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'Datos inválidos' });
  const user = await User.findByPk(id.data, { attributes: adminUserAttributes });
  if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
  return res.json({ user: adminUser(user) });
}

// Edita datos del usuario y sincroniza su ficha Student en la misma transacción.
async function update(req, res) {
  const id = idSchema.safeParse(req.params.id);
  const body = updateUserSchema.safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ message: 'Datos inválidos' });

  try {
    const user = await sequelize.transaction(async (transaction) => {
      const current = await User.findByPk(id.data, { attributes: adminUserAttributes, transaction });
      if (!current) throw Object.assign(new Error('missing'), { code: 'P2025' });
      await current.update(body.data, { transaction });
      if (body.data.firstName !== undefined || body.data.lastName !== undefined) {
        await Student.update(
          {
            ...(body.data.firstName !== undefined ? { firstName: body.data.firstName } : {}),
            ...(body.data.lastName !== undefined ? { lastName: body.data.lastName } : {}),
          },
          { where: { userId: id.data }, transaction },
        );
      }
      return adminUser(current);
    });
    return res.json({ user });
  } catch (error) {
    if (isUniqueConstraintError(error)) return res.status(409).json({ message: 'El email ya está registrado' });
    if (error.code === 'P2025') return res.status(404).json({ message: 'Usuario no encontrado' });
    throw error;
  }
}

// Activa o bloquea una cuenta (impidiendo que un ADMIN se desactive a sí mismo).
async function setStatus(req, res) {
  const id = idSchema.safeParse(req.params.id);
  const body = statusSchema.safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ message: 'Datos inválidos' });

  if (req.user.id === id.data && body.data.isActive === false) {
    return res.status(400).json({ message: 'No puedes desactivar tu propia cuenta' });
  }

  try {
    const user = await User.findByPk(id.data, { attributes: adminUserAttributes });
    if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
    await user.update({ isActive: body.data.isActive });
    return res.json({ user: adminUser(user) });
  } catch (error) {
    if (error.code === 'P2025') return res.status(404).json({ message: 'Usuario no encontrado' });
    throw error;
  }
}

module.exports = { createUserSchema, create, list, get, update, setStatus };
