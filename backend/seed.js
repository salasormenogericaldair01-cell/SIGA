// Script único de inicialización (seed): crea niveles/grados base y el primer ADMIN si se define en .env.
const bcrypt = require('bcrypt');
const { z } = require('zod');
const { sequelize, env } = require('./db');
const { User, EducationLevel, Grade } = require('./models');
const { createUserSchema } = require('./controllers/userController');

const levels = [
  { code: 'INICIAL', name: 'Inicial', grades: [3, 4, 5].map((order) => ({ order, name: `${order} años` })) },
  { code: 'PRIMARIA', name: 'Primaria', grades: [1, 2, 3, 4, 5, 6].map((order) => ({ order, name: `${order}.º` })) },
  { code: 'SECUNDARIA', name: 'Secundaria', grades: [1, 2, 3, 4, 5].map((order) => ({ order, name: `${order}.º` })) },
];

// Garantiza que existan los 3 niveles educativos y sus 14 grados oficiales en PostgreSQL.
async function seedAcademic(db = { EducationLevel, Grade }) {
  for (const entry of levels) {
    const [level] = await db.EducationLevel.findOrCreate({
      where: { code: entry.code },
      defaults: { code: entry.code, name: entry.name },
    });
    for (const grade of entry.grades) {
      await db.Grade.findOrCreate({
        where: { educationLevelId: level.id, order: grade.order },
        defaults: { educationLevelId: level.id, ...grade },
      });
    }
  }
}

// Crea la cuenta ADMIN inicial usando ADMIN_EMAIL/ADMIN_PASSWORD/ADMIN_FIRST_NAME/ADMIN_LAST_NAME del entorno.
async function seedAdmin() {
  const input = z.object({
    ADMIN_EMAIL: z.string(),
    ADMIN_PASSWORD: z.string(),
    ADMIN_FIRST_NAME: z.string(),
    ADMIN_LAST_NAME: z.string(),
  }).safeParse(process.env);

  if (!input.success) {
    console.log('Variables ADMIN_* no definidas; se omitió la creación de ADMIN.');
    return;
  }

  const data = createUserSchema.parse({
    email: input.data.ADMIN_EMAIL,
    password: input.data.ADMIN_PASSWORD,
    firstName: input.data.ADMIN_FIRST_NAME,
    lastName: input.data.ADMIN_LAST_NAME,
    role: 'ADMIN',
  });

  const existing = await User.findOne({ where: { email: data.email }, attributes: ['id'], raw: true });
  if (existing) {
    console.log('El email ADMIN ya existe; no se modificó la cuenta.');
    return;
  }

  try {
    await User.create({
      email: data.email,
      passwordHash: await bcrypt.hash(data.password, env.BCRYPT_ROUNDS),
      firstName: data.firstName,
      lastName: data.lastName,
      role: 'ADMIN',
    });
    console.log('Primer ADMIN creado.');
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError' || error?.parent?.code === '23505') {
      console.log('El email ADMIN ya existe; no se modificó la cuenta.');
      return;
    }
    throw error;
  }
}

if (require.main === module) {
  (async () => {
    await sequelize.authenticate();
    await seedAcademic();
    console.log('Catálogo académico inicial verificado (Inicial, Primaria, Secundaria).');
    await seedAdmin();
  })().catch((error) => {
    console.error('Error ejecutando seed:', error.code || error.name || error.message);
    process.exitCode = 1;
  }).finally(() => sequelize.close());
}

module.exports = { seedAcademic, seedAdmin, levels };
