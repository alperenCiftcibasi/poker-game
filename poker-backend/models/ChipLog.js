const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Bir bakiyenin masa dışındaki değişimi. Masalardaki kazanç/kayıp ayrıca yazılmaz: iki kayıt
// arasındaki bakiye farkından hesaplanır (bkz. game/chipLog.js).
const ChipLog = sequelize.define('ChipLog', {
    userId: { type: DataTypes.INTEGER, allowNull: false },
    currency: { type: DataTypes.STRING, allowNull: false }, // 'chips' | 'tournamentChips' (User sütunu)
    // 'start' | 'admin' | 'refill' | 'treat' | 'entry' | 'prize' | 'refund'
    kind: { type: DataTypes.STRING, allowNull: false },
    amount: { type: DataTypes.INTEGER, allowNull: false },
    balance: { type: DataTypes.INTEGER, allowNull: false }, // işlemden sonraki toplam bakiye
    note: { type: DataTypes.STRING, allowNull: false, defaultValue: '' }
}, {
    timestamps: true,
    updatedAt: false,
    indexes: [{ name: 'chip_logs_user', fields: ['userId', 'currency', 'id'] }]
});

module.exports = ChipLog;
