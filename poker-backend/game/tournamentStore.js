// 🏆 Sit & Go'nun para tarafı: giriş ücreti, ödül ve iade. Her adım tek transaction'dır;
// durum koşullu güncellenir, bu yüzden bir turnuva iki kez ödenemez veya hem ödenip hem iade edilemez.

const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentEntry = require('../models/TournamentEntry');
const ChipLog = require('../models/ChipLog');
const { activeTables } = require('./tableRegistry');
const { chipCol, withUserLocks, withRetry, creditHolder } = require('./bankroll');

// Hesaba turnuva parası ekler ve çip hareketi olarak kaydeder.
async function pay(tournament, userId, amount, kind, transaction) {
    const currency = tournament.currency;
    await User.increment(currency, { by: amount, where: { id: userId }, transaction });
    const user = await User.findByPk(userId, { attributes: [currency], transaction });
    if (!user) return; // hesap silinmiş
    await ChipLog.create({
        userId, currency, kind, amount, balance: user[currency], note: tournament.tableName
    }, { transaction });
}

const fail = (message) => ({ success: false, message });

// Giriş ücretlerini tahsil edip turnuvayı başlatır. Ücret kayıtta değil, burada alınır.
async function startTournament(table) {
    if (table.tournamentStatus !== 'registering') return fail('Turnuva zaten başladı.');
    if (table.players.length < 2) return fail('Turnuva için en az 2 oyuncu gerekli.');
    table.tournamentStarting = true; // bu sırada kayıt / ayrılma kapalı
    try {
        return await withUserLocks(table.players.map(p => p.id), async () => {
            const col = chipCol(table);
            const { entryFee } = table;
            // Kayıttan sonra bakiyesi düşenler (ör. çay ısmarladı) katılamaz
            table.players.filter(p => p.bankChips < entryFee).forEach(p => table.removePlayer(p.id));
            const entrants = [...table.players];
            if (entrants.length < 2) return fail('Giriş ücretini karşılayan en az 2 oyuncu gerekli.');
            const prizePool = entryFee * entrants.length;

            const { id } = await sequelize.transaction(async (transaction) => {
                const tournament = await Tournament.create({
                    tableName: table.name || `Masa #${table.id}`, currency: col, entryFee, prizePool, status: 'running'
                }, { transaction });
                await TournamentEntry.bulkCreate(entrants.map(p => ({
                    tournamentId: tournament.id, userId: p.id, username: p.username, currency: col, entryFee
                })), { transaction });
                for (const p of entrants) {
                    await User.update({ [col]: p.bankChips - entryFee }, { where: { id: p.id }, transaction });
                }
                await ChipLog.bulkCreate(entrants.map(p => ({
                    userId: p.id, currency: col, kind: 'entry', amount: -entryFee,
                    balance: p.bankChips - entryFee, note: tournament.tableName
                })), { transaction });
                return tournament;
            });
            entrants.forEach(p => { p.bankChips -= entryFee; });

            // Tahsilat sürerken masa silindiyse geri ver
            if (![...activeTables.values()].includes(table)) {
                await refundLocked(id);
                return fail('Masa kapatıldı.');
            }
            return table.beginTournament({ id, prizePool });
        });
    } finally {
        table.tournamentStarting = false;
    }
}

// Turnuva bitti: sıralamayı yazar, ödülleri dağıtır.
function finishTournament({ id, currency, places }) {
    const paid = places.filter(p => p.prize > 0);
    return withUserLocks(paid.map(p => p.id), async () => {
        const done = await withRetry(() => sequelize.transaction(async (transaction) => {
            const [changed] = await Tournament.update({ status: 'finished' }, { where: { id, status: 'running' }, transaction });
            if (!changed) return false; // iptal/iade edilmiş
            for (const p of places) {
                await TournamentEntry.update({ place: p.place, prize: p.prize },
                    { where: { tournamentId: id, userId: p.id }, transaction });
            }
            const tournament = await Tournament.findByPk(id, { transaction });
            for (const p of paid) await pay(tournament, p.id, p.prize, 'prize', transaction);
            return true;
        }));
        if (done) paid.forEach(p => creditHolder(p.id, currency, p.prize));
        return done;
    });
}

// Kullanıcı kilitleri ALINMIŞ olmalı.
async function refundLocked(id) {
    const entries = await TournamentEntry.findAll({ where: { tournamentId: id } });
    const done = await withRetry(() => sequelize.transaction(async (transaction) => {
        const [changed] = await Tournament.update({ status: 'cancelled' }, { where: { id, status: 'running' }, transaction });
        if (!changed) return false;
        const tournament = await Tournament.findByPk(id, { transaction });
        for (const e of entries) await pay(tournament, e.userId, e.entryFee, 'refund', transaction);
        return true;
    }));
    if (done) entries.forEach(e => creditHolder(e.userId, e.currency, e.entryFee));
    return done;
}

// Yarıda kalan turnuvayı iptal eder, elenenler dahil herkese giriş ücretini iade eder.
async function refundTournament(id) {
    const entries = await TournamentEntry.findAll({ attributes: ['userId'], where: { tournamentId: id } });
    return withUserLocks(entries.map(e => e.userId), () => refundLocked(id));
}

// Açılışta: sunucu kapanınca yarıda kalan turnuvaları iade et.
// startedBefore: bu süreçte başlayan yeni turnuvalara dokunmamak için sunucunun açılış anı.
async function recoverTournaments(startedBefore) {
    const abandoned = await Tournament.findAll({
        where: { status: 'running', createdAt: { [Op.lt]: startedBefore } }
    });
    for (const t of abandoned) {
        if (await refundTournament(t.id)) console.log(`↩️  Yarıda kalan turnuva #${t.id} iade edildi.`);
    }
    return abandoned.length;
}

// Oyuncunun sonuçlanmış turnuvaları, çip türüne göre toplanmış
async function getTournamentStats(userId) {
    const entries = await TournamentEntry.findAll({ where: { userId, place: { [Op.ne]: null } } });
    return ['chips', 'tournamentChips'].map(currency => {
        const mine = entries.filter(e => e.currency === currency);
        const sum = (field) => mine.reduce((total, e) => total + e[field], 0);
        return {
            currency: currency === 'chips' ? 'normal' : 'tournament',
            played: mine.length,
            wins: mine.filter(e => e.place === 1).length,
            prizes: sum('prize'),
            fees: sum('entryFee')
        };
    }).filter(s => s.played > 0);
}

module.exports = { startTournament, finishTournament, refundTournament, recoverTournaments, getTournamentStats };
