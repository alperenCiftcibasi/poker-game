const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Bir oyuncunun kazandığı rozet. Rozetlerin adı ve koşulu game/badges.js'te.
const Badge = sequelize.define('Badge', {
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    badge: { type: DataTypes.STRING, primaryKey: true }
}, {
    timestamps: true,
    updatedAt: false
});

module.exports = Badge;
