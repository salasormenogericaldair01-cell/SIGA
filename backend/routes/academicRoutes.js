// Rutas 3 — Estructura académica (/api/education-levels, /grades, /academic-periods, /sections).
const express = require('express');
const { educationLevels, grades, academicPeriods, sections } = require('../controllers/academicController');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();
const staffOnly = [authenticate, authorizeRoles('ADMIN', 'SECRETARIA')];

function mountBasicCrud(basePath, handler) {
  router.get(basePath, ...staffOnly, handler.list);
  router.get(`${basePath}/:id`, ...staffOnly, handler.get);
  router.post(basePath, ...staffOnly, handler.create);
  router.patch(`${basePath}/:id`, ...staffOnly, handler.update);
}

mountBasicCrud('/education-levels', educationLevels);
mountBasicCrud('/grades', grades);
mountBasicCrud('/academic-periods', academicPeriods);
mountBasicCrud('/sections', sections);

module.exports = router;
