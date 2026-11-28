// Controlador 3 — Estructura académica: Niveles educativos, Grados, Periodos académicos y Secciones.
const { Op, Transaction } = require('sequelize');
const { z } = require('zod');
const {
  sequelize,
  EducationLevel,
  Grade,
  AcademicPeriod,
  Section,
  Enrollment,
  GradeRecord,
  AttendanceRecord,
} = require('../models');
const {
  AppError,
  activeFilterSchema,
  createCrudHandlers,
  nonemptySchema,
  toDateOnlyISO,
  uuidSchema,
} = require('../middleware/auth');

const modelMap = {
  educationLevel: EducationLevel,
  grade: Grade,
  academicPeriod: AcademicPeriod,
  section: Section,
};

const missingAcademic = (resource) => new AppError(404, `${resource} no encontrado`);
const invalidAcademic = (message) => new AppError(400, message);

// Exige que un registro padre (Nivel, Grado o Periodo) exista y esté activo antes de crear hijos.
async function requireActiveAcademic(modelKey, id, label) {
  const record = await modelMap[modelKey].findByPk(id);
  if (!record) throw missingAcademic(label);
  if (!record.isActive) throw invalidAcademic(`${label} inactivo`);
  return record;
}

// Regla peruana de grados: Inicial (3-5 años), Primaria (1-6), Secundaria (1-5).
function assertGradeOrder(code, order) {
  const allowed = code === 'INICIAL' ? [3, 4, 5] : code === 'PRIMARIA' ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  if (!allowed.includes(order)) throw invalidAcademic('Orden inválido para el nivel');
}

function assertPeriodDates(startDate, endDate) {
  if (toDateOnlyISO(startDate) >= toDateOnlyISO(endDate)) {
    throw invalidAcademic('La fecha inicial debe ser anterior a la final');
  }
}

// ---------------------------------------------------------------------------
// 1. Niveles educativos (/api/education-levels)
// ---------------------------------------------------------------------------
const nameSchema = z.string().trim().min(1).max(100);
const educationLevels = createCrudHandlers({
  itemKey: 'item',
  listKey: 'items',
  schemas: {
    create: z.strictObject({
      code: z.enum(['INICIAL', 'PRIMARIA', 'SECUNDARIA']),
      name: nameSchema,
      isActive: z.boolean().optional(),
    }),
    patch: nonemptySchema(z.strictObject({
      name: nameSchema.optional(),
      isActive: z.boolean().optional(),
    })),
    filters: z.strictObject({ isActive: activeFilterSchema }),
  },
  service: {
    async list(filters) {
      return EducationLevel.findAll({ where: filters, order: [['code', 'ASC'], ['id', 'ASC']] });
    },
    async get(id) {
      const record = await EducationLevel.findByPk(id);
      if (!record) throw missingAcademic('educationLevel');
      return record;
    },
    async create(data) {
      return EducationLevel.create(data);
    },
    async update(id, data) {
      const record = await EducationLevel.findByPk(id);
      if (!record) throw missingAcademic('educationLevel');
      return record.update(data);
    },
  },
});

// ---------------------------------------------------------------------------
// 2. Grados escolares (/api/grades)
// ---------------------------------------------------------------------------
const gradeInclude = [
  { model: EducationLevel, as: 'educationLevel', attributes: ['id', 'code', 'name', 'isActive'] },
];

async function findGrade(id) {
  const record = await Grade.findByPk(id, { include: gradeInclude });
  if (!record) throw missingAcademic('grade');
  return record;
}

const grades = createCrudHandlers({
  itemKey: 'item',
  listKey: 'items',
  schemas: {
    create: z.strictObject({
      educationLevelId: uuidSchema,
      name: nameSchema,
      order: z.number().int(),
      isActive: z.boolean().optional(),
    }),
    patch: nonemptySchema(z.strictObject({
      name: nameSchema.optional(),
      order: z.number().int().optional(),
      isActive: z.boolean().optional(),
    })),
    filters: z.strictObject({
      educationLevelId: uuidSchema.optional(),
      isActive: activeFilterSchema,
    }),
  },
  service: {
    async list(filters) {
      return Grade.findAll({
        where: filters,
        order: [
          [{ model: EducationLevel, as: 'educationLevel' }, 'code', 'ASC'],
          ['order', 'ASC'],
          ['id', 'ASC'],
        ],
        include: gradeInclude,
      });
    },
    get: findGrade,
    async create(data) {
      const level = await requireActiveAcademic('educationLevel', data.educationLevelId, 'Nivel');
      assertGradeOrder(level.code, data.order);
      const created = await Grade.create(data);
      return findGrade(created.id);
    },
    async update(id, data) {
      const current = await findGrade(id);
      if (data.order !== undefined) {
        const level = await EducationLevel.findByPk(current.educationLevelId);
        assertGradeOrder(level.code, data.order);
      }
      await current.update(data);
      return findGrade(id);
    },
  },
});

// ---------------------------------------------------------------------------
// 3. Periodos académicos (/api/academic-periods)
// ---------------------------------------------------------------------------
const periodDate = z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`));
const academicPeriods = createCrudHandlers({
  itemKey: 'item',
  listKey: 'items',
  errorOptions: { conflict2034Message: 'El periodo cambió durante la operación. Inténtalo de nuevo.' },
  schemas: {
    create: z.strictObject({
      name: nameSchema,
      startDate: periodDate,
      endDate: periodDate,
      isActive: z.boolean().optional(),
    }),
    patch: nonemptySchema(z.strictObject({
      name: nameSchema.optional(),
      startDate: periodDate.optional(),
      endDate: periodDate.optional(),
      isActive: z.boolean().optional(),
    })),
    filters: z.strictObject({ isActive: activeFilterSchema }),
  },
  service: {
    async list(filters) {
      return AcademicPeriod.findAll({ where: filters, order: [['startDate', 'DESC'], ['id', 'ASC']] });
    },
    async get(id) {
      const record = await AcademicPeriod.findByPk(id);
      if (!record) throw missingAcademic('academicPeriod');
      return record;
    },
    async create(data) {
      assertPeriodDates(data.startDate, data.endDate);
      return AcademicPeriod.create({
        ...data,
        startDate: toDateOnlyISO(data.startDate),
        endDate: toDateOnlyISO(data.endDate),
      });
    },
    // Bloquea recortes de fechas con transacción SERIALIZABLE si dejarían asistencias fuera del periodo.
    async update(id, data) {
      return sequelize.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE },
        async (transaction) => {
          const current = await AcademicPeriod.findByPk(id, { transaction });
          if (!current) throw missingAcademic('academicPeriod');
          const start = toDateOnlyISO(data.startDate || current.startDate);
          const end = toDateOnlyISO(data.endDate || current.endDate);
          assertPeriodDates(start, end);
          if (data.startDate || data.endDate) {
            const [enrollments, gradeCount, attendanceOutside] = await Promise.all([
              Enrollment.count({ where: { academicPeriodId: id }, transaction }),
              GradeRecord.count({
                include: [{ model: Enrollment, as: 'enrollment', where: { academicPeriodId: id }, required: true }],
                transaction,
              }),
              AttendanceRecord.count({
                where: { [Op.or]: [{ date: { [Op.lt]: start } }, { date: { [Op.gt]: end } }] },
                include: [{ model: Enrollment, as: 'enrollment', where: { academicPeriodId: id }, required: true }],
                transaction,
              }),
            ]);
            if (attendanceOutside > 0) {
              throw new AppError(409, 'Las fechas dejarían asistencias fuera del periodo');
            }
            void enrollments;
            void gradeCount;
          }
          return current.update(
            {
              ...data,
              ...(data.startDate ? { startDate: toDateOnlyISO(data.startDate) } : {}),
              ...(data.endDate ? { endDate: toDateOnlyISO(data.endDate) } : {}),
            },
            { transaction },
          );
        },
      );
    },
  },
});

// ---------------------------------------------------------------------------
// 4. Secciones o aulas (/api/sections)
// ---------------------------------------------------------------------------
const sectionInclude = [
  {
    model: Grade,
    as: 'grade',
    attributes: ['id', 'name', 'order', 'isActive'],
    include: [{ model: EducationLevel, as: 'educationLevel', attributes: ['id', 'code', 'name', 'isActive'] }],
  },
  {
    model: AcademicPeriod,
    as: 'academicPeriod',
    attributes: ['id', 'name', 'startDate', 'endDate', 'isActive'],
  },
];

async function findSection(id) {
  const record = await Section.findByPk(id, { include: sectionInclude });
  if (!record) throw missingAcademic('section');
  return record;
}

const sectionName = z.string().trim().min(1).max(100).transform((value) => value.toUpperCase());
const sections = createCrudHandlers({
  itemKey: 'item',
  listKey: 'items',
  schemas: {
    create: z.strictObject({
      gradeId: uuidSchema,
      academicPeriodId: uuidSchema,
      name: sectionName,
      isActive: z.boolean().optional(),
    }),
    patch: nonemptySchema(z.strictObject({
      name: sectionName.optional(),
      isActive: z.boolean().optional(),
    })),
    filters: z.strictObject({
      gradeId: uuidSchema.optional(),
      academicPeriodId: uuidSchema.optional(),
      isActive: activeFilterSchema,
    }),
  },
  service: {
    async list(filters) {
      return Section.findAll({
        where: filters,
        order: [
          [{ model: AcademicPeriod, as: 'academicPeriod' }, 'startDate', 'ASC'],
          [{ model: Grade, as: 'grade' }, { model: EducationLevel, as: 'educationLevel' }, 'code', 'ASC'],
          [{ model: Grade, as: 'grade' }, 'order', 'ASC'],
          ['name', 'ASC'],
          ['id', 'ASC'],
        ],
        include: sectionInclude,
      });
    },
    get: findSection,
    async create(data) {
      const grade = await requireActiveAcademic('grade', data.gradeId, 'Grado');
      await requireActiveAcademic('educationLevel', grade.educationLevelId, 'Nivel');
      await requireActiveAcademic('academicPeriod', data.academicPeriodId, 'Periodo');
      const created = await Section.create(data);
      return findSection(created.id);
    },
    async update(id, data) {
      const current = await findSection(id);
      await current.update(data);
      return findSection(id);
    },
  },
});

module.exports = { educationLevels, grades, academicPeriods, sections };
