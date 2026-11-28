// Controlador 4 — Personas y matrículas: Estudiantes, Docentes y Matrículas (1 por alumno/periodo).
const { Op } = require('sequelize');
const { z } = require('zod');
const {
  sequelize,
  User,
  Student,
  Teacher,
  Enrollment,
  Section,
  Grade,
  EducationLevel,
  AcademicPeriod,
  GradeRecord,
  AttendanceRecord,
} = require('../models');
const {
  AppError,
  activeFilterSchema,
  createCrudHandlers,
  limitSchema,
  nonemptySchema,
  pageSchema,
  paginated,
  plainRecord,
  publicUserAttributes,
  toDateOnlyISO,
  uuidSchema,
} = require('../middleware/auth');

const nameSchema = z.string().trim().min(1).max(100);
const order = [['createdAt', 'ASC'], ['id', 'ASC']];

// ---------------------------------------------------------------------------
// 1. Estudiantes (/api/students)
// ---------------------------------------------------------------------------
const studentInclude = [{ model: User, as: 'user', attributes: publicUserAttributes }];
const studentCode = z.string().trim().min(1).max(50)
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]*$/));

const birthDate = z.iso.date()
  .refine((value) => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return value <= today;
  })
  .transform((value) => new Date(`${value}T00:00:00.000Z`));

async function requireRoleUser(transaction, userId, role) {
  const user = await User.findByPk(userId, { attributes: ['id', 'role', 'isActive'], transaction });
  if (!user) throw new AppError(404, 'Usuario no encontrado');
  if (!user.isActive || user.role !== role) throw new AppError(409, 'Usuario incompatible o inactivo');
}

const students = createCrudHandlers({
  itemKey: 'data',
  schemas: {
    create: z.strictObject({
      studentCode,
      firstName: nameSchema,
      lastName: nameSchema,
      birthDate,
      userId: uuidSchema.nullable().optional(),
      isActive: z.boolean().optional(),
    }),
    patch: nonemptySchema(z.strictObject({
      firstName: nameSchema.optional(),
      lastName: nameSchema.optional(),
      birthDate: birthDate.optional(),
      userId: uuidSchema.nullable().optional(),
      isActive: z.boolean().optional(),
    })),
    filters: z.strictObject({
      search: nameSchema.optional(),
      isActive: activeFilterSchema,
      page: pageSchema,
      limit: limitSchema,
    }),
  },
  service: {
    async list({ search, isActive, page, limit }) {
      const where = {
        ...(isActive === undefined ? {} : { isActive }),
        ...(search
          ? {
              [Op.or]: ['studentCode', 'firstName', 'lastName'].map((field) => ({
                [field]: { [Op.iLike]: `%${search}%` },
              })),
            }
          : {}),
      };
      const { count, rows } = await Student.findAndCountAll({
        where,
        include: studentInclude,
        order,
        offset: (page - 1) * limit,
        limit,
      });
      return paginated(rows, count, page, limit);
    },
    async get(id) {
      const student = await Student.findByPk(id, { include: studentInclude });
      if (!student) throw new AppError(404, 'Estudiante no encontrado');
      return student;
    },
    // Crea ficha y sincroniza nombres en la cuenta User vinculada si trae userId.
    async create(data) {
      return sequelize.transaction(async (transaction) => {
        if (data.userId) {
          await requireRoleUser(transaction, data.userId, 'ESTUDIANTE');
          await User.update(
            { firstName: data.firstName, lastName: data.lastName },
            { where: { id: data.userId }, transaction },
          );
        }
        const created = await Student.create(
          { ...data, birthDate: toDateOnlyISO(data.birthDate) },
          { transaction },
        );
        return Student.findByPk(created.id, { include: studentInclude, transaction });
      });
    },
    async update(id, data) {
      return sequelize.transaction(async (transaction) => {
        const current = await Student.findByPk(id, {
          attributes: ['id', 'userId', 'firstName', 'lastName'],
          transaction,
        });
        if (!current) throw new AppError(404, 'Estudiante no encontrado');
        if (data.userId) await requireRoleUser(transaction, data.userId, 'ESTUDIANTE');
        const targetUserId = data.userId !== undefined ? data.userId : current.userId;
        if (targetUserId && (data.userId !== undefined || data.firstName !== undefined || data.lastName !== undefined)) {
          await User.update(
            {
              firstName: data.firstName ?? current.firstName,
              lastName: data.lastName ?? current.lastName,
            },
            { where: { id: targetUserId }, transaction },
          );
        }
        await current.update(
          { ...data, ...(data.birthDate ? { birthDate: toDateOnlyISO(data.birthDate) } : {}) },
          { transaction },
        );
        return Student.findByPk(id, { include: studentInclude, transaction });
      });
    },
  },
});

// ---------------------------------------------------------------------------
// 2. Docentes (/api/teachers)
// ---------------------------------------------------------------------------
function teacherInclude(search) {
  return [{
    model: User,
    as: 'user',
    attributes: publicUserAttributes,
    ...(search
      ? {
          where: {
            [Op.or]: ['firstName', 'lastName', 'email'].map((field) => ({
              [field]: { [Op.iLike]: `%${search}%` },
            })),
          },
          required: true,
        }
      : {}),
  }];
}

const teachers = createCrudHandlers({
  itemKey: 'data',
  schemas: {
    create: z.strictObject({
      userId: uuidSchema,
      isActive: z.boolean().optional(),
    }),
    patch: z.strictObject({ isActive: z.boolean() }),
    filters: z.strictObject({
      search: nameSchema.optional(),
      isActive: activeFilterSchema,
      page: pageSchema,
      limit: limitSchema,
    }),
  },
  service: {
    async list({ search, isActive, page, limit }) {
      const where = { ...(isActive === undefined ? {} : { isActive }) };
      const { count, rows } = await Teacher.findAndCountAll({
        where,
        include: teacherInclude(search),
        order,
        offset: (page - 1) * limit,
        limit,
        distinct: true,
      });
      return paginated(rows, count, page, limit);
    },
    async get(id) {
      const teacher = await Teacher.findByPk(id, { include: teacherInclude() });
      if (!teacher) throw new AppError(404, 'Docente no encontrado');
      return teacher;
    },
    async create(data) {
      return sequelize.transaction(async (transaction) => {
        await requireRoleUser(transaction, data.userId, 'DOCENTE');
        const created = await Teacher.create(data, { transaction });
        return Teacher.findByPk(created.id, { include: teacherInclude(), transaction });
      });
    },
    async update(id, data) {
      return sequelize.transaction(async (transaction) => {
        const current = await Teacher.findByPk(id, { attributes: ['id'], transaction });
        if (!current) throw new AppError(404, 'Docente no encontrado');
        await current.update(data, { transaction });
        return Teacher.findByPk(id, { include: teacherInclude(), transaction });
      });
    },
  },
});

// ---------------------------------------------------------------------------
// 3. Matrículas (/api/enrollments)
// ---------------------------------------------------------------------------
const enrollmentInclude = [
  { model: Student, as: 'student', attributes: ['id', 'studentCode', 'firstName', 'lastName'] },
  {
    model: Section,
    as: 'section',
    attributes: ['id', 'name'],
    include: [{
      model: Grade,
      as: 'grade',
      attributes: ['id', 'name', 'order'],
      include: [{ model: EducationLevel, as: 'educationLevel', attributes: ['id', 'code', 'name'] }],
    }],
  },
  { model: AcademicPeriod, as: 'academicPeriod', attributes: ['id', 'name', 'startDate', 'endDate'] },
];

async function attachCounts(rows, transaction) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [gradeRows, attendanceRows] = await Promise.all([
    GradeRecord.findAll({
      attributes: ['enrollmentId', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where: { enrollmentId: ids },
      group: ['enrollmentId'],
      raw: true,
      ...(transaction ? { transaction } : {}),
    }),
    AttendanceRecord.findAll({
      attributes: ['enrollmentId', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where: { enrollmentId: ids },
      group: ['enrollmentId'],
      raw: true,
      ...(transaction ? { transaction } : {}),
    }),
  ]);
  const gradeMap = new Map(gradeRows.map((item) => [item.enrollmentId, Number(item.total)]));
  const attendanceMap = new Map(attendanceRows.map((item) => [item.enrollmentId, Number(item.total)]));
  return rows.map((row) => ({
    ...plainRecord(row),
    _count: {
      gradeRecords: gradeMap.get(row.id) || 0,
      attendanceRecords: attendanceMap.get(row.id) || 0,
    },
  }));
}

async function requireActiveStudent(transaction, id) {
  const student = await Student.findByPk(id, { attributes: ['id', 'isActive'], transaction });
  if (!student) throw new AppError(404, 'Estudiante no encontrado');
  if (!student.isActive) throw new AppError(409, 'Estudiante inactivo');
}

async function requireActiveSection(transaction, id) {
  const section = await Section.findByPk(id, {
    include: [
      { model: Grade, as: 'grade', include: [{ model: EducationLevel, as: 'educationLevel' }] },
      { model: AcademicPeriod, as: 'academicPeriod' },
    ],
    transaction,
  });
  if (!section) throw new AppError(404, 'Sección no encontrada');
  if (!section.isActive || !section.grade.isActive || !section.grade.educationLevel.isActive || !section.academicPeriod.isActive) {
    throw new AppError(409, 'Referencia académica inactiva');
  }
  return section;
}

async function getEnrollment(id, transaction) {
  const record = await Enrollment.findByPk(id, {
    include: enrollmentInclude,
    ...(transaction ? { transaction } : {}),
  });
  if (!record) throw new AppError(404, 'Matrícula no encontrada');
  const [gradeRecords, attendanceRecords] = await Promise.all([
    GradeRecord.count({ where: { enrollmentId: id }, ...(transaction ? { transaction } : {}) }),
    AttendanceRecord.count({ where: { enrollmentId: id }, ...(transaction ? { transaction } : {}) }),
  ]);
  return { ...plainRecord(record), _count: { gradeRecords, attendanceRecords } };
}

const enrollmentStatus = z.enum(['ACTIVE', 'CANCELLED']);
const enrollments = createCrudHandlers({
  itemKey: 'data',
  schemas: {
    create: z.strictObject({ studentId: uuidSchema, sectionId: uuidSchema }),
    patch: nonemptySchema(z.strictObject({
      sectionId: uuidSchema.optional(),
      status: enrollmentStatus.optional(),
    })),
    filters: z.strictObject({
      studentId: uuidSchema.optional(),
      sectionId: uuidSchema.optional(),
      academicPeriodId: uuidSchema.optional(),
      status: enrollmentStatus.optional(),
      page: pageSchema,
      limit: limitSchema,
    }),
  },
  service: {
    async list({ studentId, sectionId, academicPeriodId, status, page, limit }) {
      const where = {
        ...(studentId ? { studentId } : {}),
        ...(sectionId ? { sectionId } : {}),
        ...(academicPeriodId ? { academicPeriodId } : {}),
        ...(status ? { status } : {}),
      };
      const { count, rows } = await Enrollment.findAndCountAll({
        where,
        include: enrollmentInclude,
        order,
        offset: (page - 1) * limit,
        limit,
        distinct: true,
      });
      return paginated(await attachCounts(rows), count, page, limit);
    },
    get: (id) => getEnrollment(id),
    async create({ studentId, sectionId }) {
      return sequelize.transaction(async (transaction) => {
        await requireActiveStudent(transaction, studentId);
        const section = await requireActiveSection(transaction, sectionId);
        const existing = await Enrollment.findOne({
          where: { studentId, academicPeriodId: section.academicPeriodId },
          transaction,
        });
        if (existing) throw new AppError(409, 'El estudiante ya tiene matrícula en ese periodo');
        const created = await Enrollment.create(
          { studentId, sectionId, academicPeriodId: section.academicPeriodId },
          { transaction },
        );
        return getEnrollment(created.id, transaction);
      });
    },
    async update(id, data) {
      return sequelize.transaction(async (transaction) => {
        const current = await Enrollment.findByPk(id, { transaction });
        if (!current) throw new AppError(404, 'Matrícula no encontrada');
        if (data.sectionId && data.sectionId !== current.sectionId) {
          const [grades, attendance] = await Promise.all([
            GradeRecord.count({ where: { enrollmentId: id }, transaction }),
            AttendanceRecord.count({ where: { enrollmentId: id }, transaction }),
          ]);
          if (grades > 0 || attendance > 0) {
            throw new AppError(409, 'La matrícula tiene notas o asistencias en su sección actual');
          }
        }
        if (data.sectionId !== undefined || data.status === 'ACTIVE') {
          await requireActiveStudent(transaction, current.studentId);
          const section = await requireActiveSection(transaction, data.sectionId || current.sectionId);
          if (section.academicPeriodId !== current.academicPeriodId) {
            throw new AppError(409, 'La sección pertenece a otro periodo');
          }
        }
        await current.update(data, { transaction });
        return getEnrollment(id, transaction);
      });
    },
  },
});

module.exports = { students, teachers, enrollments };
