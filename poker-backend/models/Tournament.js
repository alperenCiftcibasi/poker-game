const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Başlamış bir Sit & Go. 'running' kalan kayıt, sunucunun turnuva sürerken kapandığını
// gösterir: açılışta giriş ücretleri iade edilir (bkz. game/tournamentStore.js).
const Tournament = sequelize.define('Tournament', {
    tableName: { type: DataTypes.STRING, allowNull: false },
    currency: { type: DataTypes.STRING, allowNull: false }, // 'chips' | 'tournamentChips' (User sütunu)
    entryFee: { type: DataTypes.INTEGER, allowNull: false },
    prizePool: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.STRING, allowNull: false }    // 'running' | 'finished' | 'cancelled'
}, {
    timestamps: true
});

module.exports = Tournament;
