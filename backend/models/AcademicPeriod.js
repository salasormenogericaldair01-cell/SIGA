// Modelo AcademicPeriod: años o periodos lectivos con rango de fechas startDate < endDate.
const { DataTypes } = require('sequelize');
const { sequelize } = require('../db');

const AcademicPeriod = sequelize.define('AcademicPeriod', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING, allowNull: false, unique: true },
  startDate: { type: DataTypes.DATEONLY, allowNull: false },
  endDate: { type: DataTypes.DATEONLY, allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, {
  tableName: 'AcademicPeriod',
  freezeTableName: true,
  timestamps: true,
});

module.exports = AcademicPeriod;
