// Controlador 5 — Cursos, Asignaciones docentes, Calificaciones y Asistencia (con control de alcance IDOR).
const { Op } = require('sequelize');
const { z } = require('zod');
const {
  sequelize,
  Course,
  Section,
  Grade,
  EducationLevel,
  AcademicPeriod,
  Teacher,
  User,
  Enrollment,
  Student,
  TeachingAssignment,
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
  publicUserAttributes,
  respondError,
  toDateOnlyISO,
  todayLimaISO,
  uuidSchema,
} = require('../middleware/auth');

const order = [['createdAt', 'ASC'], ['id', 'ASC']];
const nameSchema = z.string().trim().min(1).max(100);
const courseCode = z.string().trim().min(1).max(50)
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]*$/));

// ---------------------------------------------------------------------------
// 1. Control de alcance por rol (prevención IDOR/BOLA para DOCENTE y ESTUDIANTE)
// ---------------------------------------------------------------------------
async function scopeFor(user, transaction) {
  if (user.role === 'DOCENTE') {
    const teacher = await Teacher.findOne({
      where: { userId: user.id },
      attributes: ['id'],
      ...(transaction ? { transaction } : {}),
    });
    if (!teacher) throw new AppError(403, 'Perfil docente requerido');
    return { role: user.role, teacherId: teacher.id };
  }
  if (user.role === 'ESTUDIANTE') {
    const student = await Student.findOne({
      where: { userId: user.id },
      attributes: ['id'],
      ...(transaction ? { transaction } : {}),
    });
    if (!student) throw new AppError(403, 'Perfil estudiante requerido');
    return { role: user.role, studentId: student.id };
  }
  return { role: user.role };
}

function assertAssignmentScope(scope, assignment) {
  if (scope.role === 'DOCENTE' && assignment.teacherId !== scope.teacherId) {
    throw new AppError(403, 'Asignación fuera de alcance');
  }
}

function assertRecordScope(scope, record) {
  if (scope.role === 'DOCENTE' && record.teachingAssignment?.teacherId !== scope.teacherId) {
    throw new AppError(403, 'Registro fuera de alcance');
  }
  if (scope.role === 'ESTUDIANTE' && record.enrollment?.studentId !== scope.studentId) {
    throw new AppError(403, 'Registro fuera de alcance');
  }
}

function assertWriter(scope) {
  if (!['ADMIN', 'DOCENTE'].includes(scope.role)) throw new AppError(403, 'Sin permiso de escritura');
}

// Exige que curso, sección, grado, nivel, periodo y docente estén activos antes de operar.
async function requireActiveAssignmentRelations(transaction, { courseId, sectionId, teacherId }) {
  const course = await Course.findByPk(courseId, { transaction });
  if (!course) throw new AppError(404, 'Curso no encontrado');

  const section = await Section.findByPk(sectionId, {
    include: [
      { model: Grade, as: 'grade', include: [{ model: EducationLevel, as: 'educationLevel' }] },
      { model: AcademicPeriod, as: 'academicPeriod' },
    ],
    transaction,
  });
  if (!section) throw new AppError(404, 'Sección no encontrada');

  const teacher = await Teacher.findByPk(teacherId, {
    include: [{ model: User, as: 'user', attributes: ['id', 'role', 'isActive'] }],
    transaction,
  });
  if (!teacher) throw new AppError(404, 'Docente no encontrado');

  if (
    !course.isActive
    || !section.isActive
    || !section.grade.isActive
    || !section.grade.educationLevel.isActive
    || !section.academicPeriod.isActive
    || !teacher.isActive
    || !teacher.user.isActive
    || teacher.user.role !== 'DOCENTE'
  ) {
    throw new AppError(409, 'Referencia académica o docente inactivo o incompatible');
  }
  return { course, section, teacher };
}

// ---------------------------------------------------------------------------
// 2. Cursos (/api/courses)
// ---------------------------------------------------------------------------
const courses = createCrudHandlers({
  itemKey: 'data',
  schemas: {
    create: z.strictObject({ code: courseCode, name: nameSchema, isActive: z.boolean().optional() }),
    patch: nonemptySchema(z.strictObject({ name: nameSchema.optional(), isActive: z.boolean().optional() })),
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
          ? { [Op.or]: [{ code: { [Op.iLike]: `%${search}%` } }, { name: { [Op.iLike]: `%${search}%` } }] }
          : {}),
      };
      const { count, rows } = await Course.findAndCountAll({
        where,
        order,
        offset: (page - 1) * limit,
        limit,
      });
      return paginated(rows, count, page, limit);
    },
    async get(id) {
      const course = await Course.findByPk(id);
      if (!course) throw new AppError(404, 'Curso no encontrado');
      return course;
    },
    async create(data) {
      return Course.create(data);
    },
    async update(id, data) {
      const course = await Course.findByPk(id);
      if (!course) throw new AppError(404, 'Curso no encontrado');
      return course.update(data);
    },
  },
});

// ---------------------------------------------------------------------------
// 3. Asignaciones docentes (/api/teaching-assignments) y alumnos de "Mi aula"
// ---------------------------------------------------------------------------
function assignmentInclude(academicPeriodId) {
  return [
    { model: Course, as: 'course', attributes: ['id', 'code', 'name'] },
    {
      model: Section,
      as: 'section',
      attributes: ['id', 'name'],
      ...(academicPeriodId ? { where: { academicPeriodId }, required: true } : {}),
      include: [
        { model: AcademicPeriod, as: 'academicPeriod', attributes: ['id', 'name'] },
        {
          model: Grade,
          as: 'grade',
          attributes: ['id', 'name'],
          include: [{ model: EducationLevel, as: 'educationLevel', attributes: ['id', 'code', 'name'] }],
        },
      ],
    },
    {
      model: Teacher,
      as: 'teacher',
      attributes: ['id'],
      include: [{ model: User, as: 'user', attributes: publicUserAttributes }],
    },
  ];
}

const assignmentService = {
  async list(filters, user) {
    const scope = await scopeFor(user);
    const { courseId, sectionId, teacherId, academicPeriodId, isActive, page, limit } = filters;
    const requested = {
      ...(courseId ? { courseId } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(teacherId ? { teacherId } : {}),
      ...(isActive === undefined ? {} : { isActive }),
    };
    const where = { ...requested, ...(scope.role === 'DOCENTE' ? { teacherId: scope.teacherId } : {}) };
    const { count, rows } = await TeachingAssignment.findAndCountAll({
      where,
      include: assignmentInclude(academicPeriodId),
      order,
      offset: (page - 1) * limit,
      limit,
      distinct: true,
    });
    return paginated(rows, count, page, limit);
  },

  async get(id, user, transaction) {
    const scope = await scopeFor(user, transaction);
    const assignment = await TeachingAssignment.findByPk(id, {
      include: assignmentInclude(),
      ...(transaction ? { transaction } : {}),
    });
    if (!assignment) throw new AppError(404, 'Asignación no encontrada');
    assertAssignmentScope(scope, assignment);
    return assignment;
  },

  async create(data) {
    return sequelize.transaction(async (transaction) => {
      await requireActiveAssignmentRelations(transaction, data);
      const created = await TeachingAssignment.create(data, { transaction });
      return TeachingAssignment.findByPk(created.id, { include: assignmentInclude(), transaction });
    });
  },

  async update(id, data) {
    return sequelize.transaction(async (transaction) => {
      const current = await TeachingAssignment.findByPk(id, { transaction });
      if (!current) throw new AppError(404, 'Asignación no encontrada');
      if (data.teacherId !== undefined || data.isActive === true) {
        await requireActiveAssignmentRelations(transaction, {
          courseId: current.courseId,
          sectionId: current.sectionId,
          teacherId: data.teacherId || current.teacherId,
        });
      }
      await current.update(data, { transaction });
      return TeachingAssignment.findByPk(id, { include: assignmentInclude(), transaction });
    });
  },
};

const assignmentEnrollmentsSchema = z.strictObject({
  status: z.enum(['ACTIVE', 'CANCELLED']).optional(),
  page: pageSchema,
  limit: limitSchema,
});

const teachingAssignments = {
  ...createCrudHandlers({
    itemKey: 'data',
    service: assignmentService,
    schemas: {
      create: z.strictObject({ courseId: uuidSchema, sectionId: uuidSchema, teacherId: uuidSchema }),
      patch: nonemptySchema(z.strictObject({ teacherId: uuidSchema.optional(), isActive: z.boolean().optional() })),
      filters: z.strictObject({
        courseId: uuidSchema.optional(),
        sectionId: uuidSchema.optional(),
        teacherId: uuidSchema.optional(),
        academicPeriodId: uuidSchema.optional(),
        isActive: activeFilterSchema,
        page: pageSchema,
        limit: limitSchema,
      }),
    },
  }),
  async listEnrollments(req, res) {
    const id = uuidSchema.safeParse(req.params.id);
    const query = assignmentEnrollmentsSchema.safeParse(req.query);
    if (!id.success || !query.success) return res.status(400).json({ message: 'Datos inválidos' });
    try {
      const assignment = await assignmentService.get(id.data, req.user);
      const { status, page, limit } = query.data;
      const { count, rows } = await Enrollment.findAndCountAll({
        where: { sectionId: assignment.sectionId, ...(status ? { status } : {}) },
        attributes: ['id', 'status', 'sectionId'],
        include: [{ model: Student, as: 'student', attributes: ['id', 'studentCode', 'firstName', 'lastName'] }],
        order,
        offset: (page - 1) * limit,
        limit,
        distinct: true,
      });
      return res.json(paginated(rows, count, page, limit));
    } catch (error) {
      return respondError(error, res);
    }
  },
};

// ---------------------------------------------------------------------------
// 4. Calificaciones (/api/grade-records) y Asistencias (/api/attendance-records)
// ---------------------------------------------------------------------------
function buildRecordInclude({ scope, academicPeriodId } = {}) {
  return [
    {
      model: TeachingAssignment,
      as: 'teachingAssignment',
      attributes: ['id', 'teacherId', 'sectionId', 'isActive'],
      ...(scope?.role === 'DOCENTE' ? { where: { teacherId: scope.teacherId }, required: true } : {}),
      ...(academicPeriodId ? { required: true } : {}),
      include: [
        { model: Course, as: 'course', attributes: ['id', 'code', 'name'] },
        {
          model: Teacher,
          as: 'teacher',
          attributes: ['id'],
          include: [{ model: User, as: 'user', attributes: ['id', 'firstName', 'lastName'] }],
        },
        {
          model: Section,
          as: 'section',
          attributes: ['id', 'name'],
          ...(academicPeriodId ? { where: { academicPeriodId }, required: true } : {}),
          include: [
            { model: AcademicPeriod, as: 'academicPeriod', attributes: ['id', 'name'] },
            {
              model: Grade,
              as: 'grade',
              attributes: ['id', 'name'],
              include: [{ model: EducationLevel, as: 'educationLevel', attributes: ['id', 'code', 'name'] }],
            },
          ],
        },
      ],
    },
    {
      model: Enrollment,
      as: 'enrollment',
      attributes: ['id', 'studentId', 'sectionId', 'status'],
      ...(scope?.role === 'ESTUDIANTE' ? { where: { studentId: scope.studentId }, required: true } : {}),
      include: [{ model: Student, as: 'student', attributes: ['id', 'studentCode', 'firstName', 'lastName'] }],
    },
  ];
}

function createRecordService(kind) {
  const Model = kind === 'gradeRecord' ? GradeRecord : AttendanceRecord;
  const missing = () => new AppError(404, kind === 'gradeRecord' ? 'Calificación no encontrada' : 'Asistencia no encontrada');

  async function validateWrite(transaction, assignmentId, enrollmentId, scope, date) {
    const assignment = await TeachingAssignment.findByPk(assignmentId, { transaction });
    if (!assignment) throw new AppError(404, 'Asignación no encontrada');
    assertAssignmentScope(scope, assignment);

    const enrollment = await Enrollment.findByPk(enrollmentId, {
      include: [{ model: Student, as: 'student', attributes: ['id', 'isActive'] }],
      transaction,
    });
    if (!enrollment) throw new AppError(404, 'Matrícula no encontrada');
    if (assignment.sectionId !== enrollment.sectionId) {
      throw new AppError(409, 'Asignación y matrícula pertenecen a secciones distintas');
    }
    if (!assignment.isActive || enrollment.status !== 'ACTIVE' || !enrollment.student.isActive) {
      throw new AppError(409, 'Asignación, matrícula o estudiante inactivo');
    }

    const { section } = await requireActiveAssignmentRelations(transaction, assignment);
    if (date) {
      const day = toDateOnlyISO(date);
      const start = toDateOnlyISO(section.academicPeriod.startDate);
      const end = toDateOnlyISO(section.academicPeriod.endDate);
      if (day < start || day > end) throw new AppError(400, 'La fecha está fuera del periodo académico');
    }
    return assignment;
  }

  return {
    async list(filters, user) {
      const scope = await scopeFor(user);
      const { teachingAssignmentId, enrollmentId, academicPeriodId, term, date, page, limit } = filters;
      const where = {
        ...(teachingAssignmentId ? { teachingAssignmentId } : {}),
        ...(enrollmentId ? { enrollmentId } : {}),
        ...(term !== undefined ? { term } : {}),
        ...(date !== undefined ? { date: toDateOnlyISO(date) } : {}),
      };
      const recordOrder = kind === 'attendanceRecord'
        ? [['date', 'DESC'], ['createdAt', 'DESC'], ['id', 'ASC']]
        : [['createdAt', 'DESC'], ['id', 'ASC']];
      const { count, rows } = await Model.findAndCountAll({
        where,
        include: buildRecordInclude({ scope, academicPeriodId }),
        order: recordOrder,
        offset: (page - 1) * limit,
        limit,
        distinct: true,
      });
      return paginated(rows, count, page, limit);
    },
    async get(id, user) {
      const scope = await scopeFor(user);
      const record = await Model.findByPk(id, { include: buildRecordInclude() });
      if (!record) throw missing();
      assertRecordScope(scope, record);
      return record;
    },
    async create(data, user) {
      return sequelize.transaction(async (transaction) => {
        const scope = await scopeFor(user, transaction);
        assertWriter(scope);
        const assignment = await validateWrite(transaction, data.teachingAssignmentId, data.enrollmentId, scope, data.date);
        const created = await Model.create(
          {
            ...data,
            ...(data.date ? { date: toDateOnlyISO(data.date) } : {}),
            sectionId: assignment.sectionId,
          },
          { transaction },
        );
        return Model.findByPk(created.id, { include: buildRecordInclude(), transaction });
      });
    },
    async update(id, data, user) {
      return sequelize.transaction(async (transaction) => {
        const scope = await scopeFor(user, transaction);
        assertWriter(scope);
        const current = await Model.findByPk(id, { transaction });
        if (!current) throw missing();
        await validateWrite(transaction, current.teachingAssignmentId, current.enrollmentId, scope, current.date);
        await current.update(data, { transaction });
        return Model.findByPk(id, { include: buildRecordInclude(), transaction });
      });
    },
    async remove(id, user) {
      return sequelize.transaction(async (transaction) => {
        const scope = await scopeFor(user, transaction);
        assertWriter(scope);
        const current = await Model.findByPk(id, { include: buildRecordInclude(), transaction });
        if (!current) throw missing();
        await validateWrite(transaction, current.teachingAssignmentId, current.enrollmentId, scope, current.date);
        await current.destroy({ transaction });
        return current;
      });
    },
  };
}

const gradeRecords = createCrudHandlers({
  itemKey: 'data',
  service: createRecordService('gradeRecord'),
  schemas: {
    create: z.strictObject({
      teachingAssignmentId: uuidSchema,
      enrollmentId: uuidSchema,
      term: z.number().int().min(1).max(4),
      value: z.enum(['AD', 'A', 'B', 'C']),
    }),
    patch: z.strictObject({ value: z.enum(['AD', 'A', 'B', 'C']) }),
    filters: z.strictObject({
      teachingAssignmentId: uuidSchema.optional(),
      enrollmentId: uuidSchema.optional(),
      academicPeriodId: uuidSchema.optional(),
      term: z.coerce.number().int().min(1).max(4).optional(),
      page: pageSchema,
      limit: limitSchema,
    }),
  },
});

const filterDate = z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`));
const attendanceDate = filterDate.refine((value) => value.toISOString().slice(0, 10) <= todayLimaISO());

const attendanceRecords = createCrudHandlers({
  itemKey: 'data',
  service: createRecordService('attendanceRecord'),
  schemas: {
    create: z.strictObject({
      teachingAssignmentId: uuidSchema,
      enrollmentId: uuidSchema,
      date: attendanceDate,
      status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'JUSTIFIED']),
    }),
    patch: z.strictObject({ status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'JUSTIFIED']) }),
    filters: z.strictObject({
      teachingAssignmentId: uuidSchema.optional(),
      enrollmentId: uuidSchema.optional(),
      academicPeriodId: uuidSchema.optional(),
      date: filterDate.optional(),
      page: pageSchema,
      limit: limitSchema,
    }),
  },
});

module.exports = { courses, teachingAssignments, gradeRecords, attendanceRecords };
