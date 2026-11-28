// Punto de entrada único del backend SIGA: configura Express, monta /api y conecta PostgreSQL.
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { sequelize, env } = require('./db');
const { notFound, errorHandler } = require('./middleware/auth');

const createAuthRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const academicRoutes = require('./routes/academicRoutes');
const peopleRoutes = require('./routes/peopleRoutes');
const courseRecordRoutes = require('./routes/courseRecordRoutes');

// Arma la aplicación Express (exportada también para pruebas unitarias sin abrir puerto).
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.use(helmet());

  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && origin !== env.CORS_ORIGIN) {
      return res.status(403).json({ message: 'Origen no permitido' });
    }
    return next();
  });

  app.use(cors({ origin: (origin, done) => done(null, !origin || origin === env.CORS_ORIGIN) }));
  app.use(express.json({ limit: '100kb' }));

  // Las 5 piezas de rutas del sistema montadas bajo /api
  app.use('/api', createAuthRoutes());
  app.use('/api/users', userRoutes);
  app.use('/api', academicRoutes);
  app.use('/api', peopleRoutes);
  app.use('/api', courseRecordRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

const app = createApp();
app.createApp = createApp;

// Arranca el servidor HTTP solo cuando se ejecuta directamente (node index.js).
if (require.main === module) {
  (async () => {
    await sequelize.authenticate();
    app.listen(env.PORT, () => {
      console.log(`API SIGA escuchando en puerto ${env.PORT}`);
    });
  })().catch((error) => {
    console.error('Error al iniciar API SIGA:', error.code || error.name || 'Error');
    process.exit(1);
  });
}

module.exports = app;
