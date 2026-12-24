const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Oynanmış bir el. Ayrıntılar HISTORY_DAYS gün saklanır (bkz. game/handHistory.js);
// kalıcı toplamlar PlayerStat'ta tutulur.
const Hand = sequelize.define('Hand', {
    tableName: { type: DataTypes.STRING, allowNull: false }, // masa silinse de geçmişte görünsün
    currency: { type: DataTypes.STRING, allowNull: false },  // 'normal' | 'tournament' | 'sitgo'
    smallBlind: { type: DataTypes.INTEGER, allowNull: false },
    bigBlind: { type: DataTypes.INTEGER, allowNull: false },
    pot: { type: DataTypes.INTEGER, allowNull: false },
    showdown: { type: DataTypes.BOOLEAN, allowNull: false },
    board: { type: DataTypes.TEXT, allowNull: false },   // JSON: kartlar
    actions: { type: DataTypes.TEXT, allowNull: false }  // JSON: [{ street, id, action, amount, allIn? }]
}, {
    timestamps: true,
    updatedAt: false
});

module.exports = Hand;
