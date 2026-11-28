// Rutas 2 — Administración de cuentas (/api/users): acceso exclusivo de ADMIN.
const express = require('express');
const userController = require('../controllers/userController');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorizeRoles('ADMIN'));
router.post('/', userController.create);
router.get('/', userController.list);
router.get('/:id', userController.get);
router.patch('/:id', userController.update);
router.patch('/:id/status', userController.setStatus);

module.exports = router;
