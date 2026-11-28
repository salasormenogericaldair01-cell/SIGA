// Seguridad transversal (JWT + roles), manejo seguro de errores y utilidades compartidas.
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { env } = require('../db');
const { User } = require('../models');

// ---------------------------------------------------------------------------
// 1. Proyección segura de usuarios (nunca exponer passwordHash ni tokenVersion)
// ---------------------------------------------------------------------------
const publicUserAttributes = ['id', 'email', 'firstName', 'lastName', 'role'];
const adminUserAttributes = [...publicUserAttributes, 'isActive', 'createdAt', 'updatedAt'];

function plainRecord(record) {
  return record && typeof record.get === 'function' ? record.get({ plain: true }) : record;
}

function publicUser(user) {
  const row = plainRecord(user);
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    role: row.role,
  };
}

function adminUser(user) {
  const row = plainRecord(user);
  return {
    ...publicUser(row),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// 2. Autenticación JWT (Bearer) y autorización por rol
// ---------------------------------------------------------------------------
async function authenticate(req, res, next) {
  const match = /^Bearer (\S+)$/.exec(req.get('Authorization') || '');
  if (!match) return res.status(401).json({ message: 'No autorizado' });

  let payload;
  try {
    payload = jwt.verify(match[1], env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ message: 'No autorizado' });
    }
    throw error;
  }

  if (
    typeof payload !== 'object'
    || !z.uuid().safeParse(payload.sub).success
    || !Number.isSafeInteger(payload.tokenVersion) || payload.tokenVersion < 0
    || typeof payload.exp !== 'number'
    || payload.exp <= Math.floor(Date.now() / 1000)
  ) {
    return res.status(401).json({ message: 'No autorizado' });
  }

  const user = await User.findByPk(payload.sub, {
    attributes: [...publicUserAttributes, 'isActive', 'tokenVersion'],
    raw: true,
  });
  if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
    return res.status(401).json({ message: 'No autorizado' });
  }

  const { isActive, tokenVersion, ...safeUser } = user;
  req.user = safeUser;
  req.tokenVersion = tokenVersion;
  return next();
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: 'No autorizado' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'Prohibido' });
    return next();
  };
}

// ---------------------------------------------------------------------------
// 3. Errores HTTP controlados, 404 y manejador global sin filtrar SQL
// ---------------------------------------------------------------------------
class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isUniqueConstraintError(error) {
  const pgCode = error?.parent?.code || error?.original?.code || error?.code;
  return error?.name === 'SequelizeUniqueConstraintError' || pgCode === '23505' || pgCode === 'P2002';
}

function respondError(error, res, { conflict2034Message = 'Conflicto concurrente; vuelve a intentar' } = {}) {
  if (error instanceof AppError) {
    return res.status(error.status).json({ message: error.message });
  }
  const pgCode = error.parent?.code || error.original?.code || error.code;
  if (isUniqueConstraintError(error)) {
    return res.status(409).json({ message: 'Registro duplicado' });
  }
  if (error.name === 'SequelizeForeignKeyConstraintError' || pgCode === '23503' || pgCode === 'P2003') {
    const constraint = String(error.parent?.constraint || error.original?.constraint || error.index || error.meta?.field_name || '');
    const composite = constraint.includes('Enrollment_sectionId_academicPeriodId_fkey')
      || /^(GradeRecord|AttendanceRecord)_(enrollmentId|teachingAssignmentId)_sectionId_fkey/.test(constraint);
    return res.status(composite ? 409 : 404).json({
      message: composite ? 'Conflicto de asociación' : 'Referencia no encontrada',
    });
  }
  if (error.name === 'SequelizeValidationError') {
    return res.status(400).json({ message: 'Datos inválidos' });
  }
  if (pgCode === '40001' || pgCode === 'P2034') {
    return res.status(409).json({ message: conflict2034Message });
  }
  if (pgCode === 'P2025') {
    return res.status(404).json({ message: 'Recurso no encontrado' });
  }
  if (pgCode === 'P2004') {
    return res.status(409).json({ message: 'Conflicto de asociación' });
  }
  if (typeof error.message === 'string'
    && /(?:GradeRecord|AttendanceRecord)_enrollmentId_sectionId_fkey/.test(error.message)) {
    return res.status(409).json({ message: 'La matrícula tiene registros académicos asociados' });
  }
  throw error;
}

function notFound(req, res) {
  res.status(404).json({ message: 'Ruta no encontrada' });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'JSON inválido' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Cuerpo de solicitud demasiado grande' });
  }
  console.error('Error interno:', err.code || err.name || 'desconocido');
  return res.status(500).json({ message: 'Error interno del servidor' });
}

// ---------------------------------------------------------------------------
// 4. Validadores base, paginación y fábrica de handlers HTTP estándar
// ---------------------------------------------------------------------------
const uuidSchema = z.uuid();
const activeFilterSchema = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);
const nonemptySchema = (schema) => schema.refine((value) => Object.keys(value).length > 0);

function paginated(data, total, page, limit) {
  return {
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

function toDateOnlyISO(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function todayLimaISO() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type) => parts.find((value) => value.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// Genera handlers list, get, create, update y remove validando con Zod.
function createCrudHandlers({
  schemas,
  service,
  itemKey = 'data',
  listKey = null,
  idSchema = uuidSchema,
  errorOptions = {},
}) {
  const handleError = (error, res) => respondError(error, res, errorOptions);

  return {
    async list(req, res) {
      const query = schemas.filters.safeParse(req.query);
      if (!query.success) return res.status(400).json({ message: 'Datos inválidos' });
      try {
        const result = await service.list(query.data, req.user);
        return res.json(listKey ? { [listKey]: result } : result);
      } catch (error) {
        return handleError(error, res);
      }
    },

    async get(req, res) {
      const id = idSchema.safeParse(req.params.id);
      if (!id.success) return res.status(400).json({ message: 'Datos inválidos' });
      try {
        return res.json({ [itemKey]: await service.get(id.data, req.user) });
      } catch (error) {
        return handleError(error, res);
      }
    },

    async create(req, res) {
      const body = schemas.create.safeParse(req.body);
      if (!body.success) return res.status(400).json({ message: 'Datos inválidos' });
      try {
        return res.status(201).json({ [itemKey]: await service.create(body.data, req.user) });
      } catch (error) {
        return handleError(error, res);
      }
    },

    async update(req, res) {
      const id = idSchema.safeParse(req.params.id);
      const body = schemas.patch.safeParse(req.body);
      if (!id.success || !body.success) return res.status(400).json({ message: 'Datos inválidos' });
      try {
        return res.json({ [itemKey]: await service.update(id.data, body.data, req.user) });
      } catch (error) {
        return handleError(error, res);
      }
    },

    async remove(req, res) {
      const id = idSchema.safeParse(req.params.id);
      if (!id.success) return res.status(400).json({ message: 'Datos inválidos' });
      try {
        return res.json({ [itemKey]: await service.remove(id.data, req.user) });
      } catch (error) {
        return handleError(error, res);
      }
    },
  };
}

module.exports = {
  authenticate,
  authorizeRoles,
  AppError,
  isUniqueConstraintError,
  respondError,
  notFound,
  errorHandler,
  plainRecord,
  publicUserAttributes,
  adminUserAttributes,
  publicUser,
  adminUser,
  uuidSchema,
  activeFilterSchema,
  pageSchema,
  limitSchema,
  nonemptySchema,
  paginated,
  toDateOnlyISO,
  todayLimaISO,
  createCrudHandlers,
};
