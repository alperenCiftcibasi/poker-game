const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

const Table = sequelize.define('Table', {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    maxPlayers: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 6 // Örneğin: 2, 6 veya 9 kişilik
    },
    smallBlind: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    bigBlind: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    minBuyIn: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    maxBuyIn: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    status: {
        type: DataTypes.STRING,
        defaultValue: 'waiting' // waiting (bekliyor), playing (oynanıyor)
    },
    type: {
        // Masanın para birimi türü: 'normal' → User.chips, 'tournament' → User.tournamentChips.
        // Oyun mekaniği ikisinde de aynı; yalnızca hangi bakiyeyle oynandığını belirler.
        type: DataTypes.STRING,
        defaultValue: 'normal' // 'normal' | 'tournament'
    },
    format: {
        // 'cash' → serbest oyun; 'sitgo' → elemeli turnuva. Giriş ücreti minBuyIn'de tutulur,
        // smallBlind/bigBlind ilk seviyenin blind'larıdır.
        type: DataTypes.STRING,
        defaultValue: 'cash'
    },
    startingStack: { type: DataTypes.INTEGER, defaultValue: 0 }, // yalnız sitgo
    levelMinutes: { type: DataTypes.INTEGER, defaultValue: 0 }   // yalnız sitgo
}, {
    timestamps: true
});

module.exports = Table;