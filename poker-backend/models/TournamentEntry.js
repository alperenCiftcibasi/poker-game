const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Bir oyuncunun bir turnuvadaki kaydı ve sonucu.
const TournamentEntry = sequelize.define('TournamentEntry', {
    tournamentId: { type: DataTypes.INTEGER, primaryKey: true },
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    username: { type: DataTypes.STRING, allowNull: false },
    currency: { type: DataTypes.STRING, allowNull: false },
    entryFee: { type: DataTypes.INTEGER, allowNull: false },
    place: { type: DataTypes.INTEGER, allowNull: true }, // null = sonuçlanmadı / iptal
    prize: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
    timestamps: false,
    indexes: [{ name: 'tournament_entries_user', fields: ['userId'] }]
});

module.exports = TournamentEntry;
