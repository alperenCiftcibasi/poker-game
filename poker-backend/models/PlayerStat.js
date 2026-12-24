const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Her sütuna AYRI nesne: Sequelize tanım nesnesine sütun adını yazar, paylaşılırsa sayaçlar karışır.
const counter = () => ({ type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 });

// Oyuncunun tüm zamanlardaki toplamları; normal ve turnuva çipi ayrı tutulur.
const PlayerStat = sequelize.define('PlayerStat', {
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    currency: { type: DataTypes.STRING, primaryKey: true }, // 'normal' | 'tournament' | 'sitgo'
    hands: counter(),
    handsWon: counter(),
    showdowns: counter(),
    showdownsWon: counter(),
    voluntaryHands: counter(), // flop öncesi gönüllü çip konan eller (VPIP)
    biggestPot: counter(),
    net: counter()
}, {
    timestamps: false
});

module.exports = PlayerStat;
