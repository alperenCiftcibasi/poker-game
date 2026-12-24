const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Bir eldeki bir oyuncu. `cards` gizli kartları da içerir: istemciye giderken
// yalnız kendi kartları ve masada açılanlar gönderilmeli (handHistory.listHands).
const HandPlayer = sequelize.define('HandPlayer', {
    handId: { type: DataTypes.INTEGER, primaryKey: true },
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    username: { type: DataTypes.STRING, allowNull: false }, // o anki adı
    cards: { type: DataTypes.TEXT, allowNull: false },      // JSON: 2 kart
    revealed: { type: DataTypes.TEXT, allowNull: false },   // JSON: açılan kart indeksleri
    hand: { type: DataTypes.STRING, allowNull: false },
    folded: { type: DataTypes.BOOLEAN, allowNull: false },
    won: { type: DataTypes.INTEGER, allowNull: false },     // pottan alınan (iade hariç)
    net: { type: DataTypes.INTEGER, allowNull: false }      // bu eldeki kâr/zarar
}, {
    timestamps: false,
    indexes: [{ name: 'hand_players_user_hand', fields: ['userId', 'handId'] }]
});

module.exports = HandPlayer;
