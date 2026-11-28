// Modelo Course: catálogo de materias/cursos del colegio con código único.
const { DataTypes } = require('sequelize');
const { sequelize } = require('../db');

const Course = sequelize.define('Course', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING, allowNull: false, unique: true },
  name: { type: DataTypes.STRING, allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, {
  tableName: 'Course',
  freezeTableName: true,
  timestamps: true,
});

module.exports = Course;
