const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Sunucu yeniden başlasa da hatırlanması gereken küçük sistem bilgileri (anahtar → değer).
const SystemState = sequelize.define('SystemState', {
    key: { type: DataTypes.STRING, primaryKey: true },
    value: { type: DataTypes.STRING, allowNull: false }
}, {
    timestamps: true
});

module.exports = SystemState;
