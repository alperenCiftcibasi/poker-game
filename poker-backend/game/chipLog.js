// 📜 Çip hareketleri: "çipim nereye gitti?" sorusunun cevabı.
// Kayıtlar bakiyeyle AYNI transaction'da yazılır (bankroll.js, tournamentStore.js).

const { Op } = require('sequelize');
const ChipLog = require('../models/ChipLog');
const User = require('../models/User');
const { getBalance } = require('./bankroll');

const PAGE_SIZE = 30;
const CURRENCIES = ['chips', 'tournamentChips'];

// Henüz kaydı olmayan hesaplara başlangıç bakiyesi yazar; sonraki farklar buna göre hesaplanır.
async function ensureStartRows(users = null) {
    const all = users || await User.findAll({ attributes: ['id', ...CURRENCIES] });
    const existing = await ChipLog.findAll({
        attributes: ['userId', 'currency'], group: ['userId', 'currency'], raw: true,
        where: { userId: all.map(u => u.id) }
    });
    const has = new Set(existing.map(r => `${r.userId}:${r.currency}`));
    await ChipLog.bulkCreate(all.flatMap(u => CURRENCIES
        .filter(currency => !has.has(`${u.id}:${currency}`))
        .map(currency => ({ userId: u.id, currency, kind: 'start', amount: 0, balance: u[currency] || 0 }))));
}

const toPublic = ({ id, kind, amount, balance, note, createdAt }) => ({ id, kind, amount, balance, note, at: createdAt });

// Bir oyuncunun hareketleri, yeniden eskiye. Kayıtların arasına masalardaki kazanç/kayıp ('play') eklenir.
// before: bu id'den eski kayıtlar (sayfalama).
async function listChipLog(userId, currency, before = null) {
    // Bakiye önce okunur: arada yazılan yeni bir kayıt sahte bir farka yol açmasın
    const current = before ? null : await getBalance(userId, currency);
    const rows = await ChipLog.findAll({
        where: { userId, currency, ...(before ? { id: { [Op.lt]: before } } : {}) },
        order: [['id', 'DESC']],
        limit: PAGE_SIZE + 1
    });
    const page = rows.slice(0, PAGE_SIZE);
    const items = [];
    const addPlay = (key, amount, balance, at) => {
        if (amount !== 0) items.push({ id: `play-${key}`, kind: 'play', amount, balance, note: '', at });
    };

    if (current !== null && page.length > 0) addPlay('now', current - page[0].balance, current, null);
    page.forEach((row, i) => {
        items.push(toPublic(row));
        const older = rows[i + 1];
        const beforeRow = row.balance - row.amount;
        if (older) addPlay(row.id, beforeRow - older.balance, beforeRow, row.createdAt);
    });
    return { balance: current, items, nextBefore: rows.length > PAGE_SIZE ? page[page.length - 1].id : null };
}

// Admin: bütün oyuncuların son hareketleri
async function listAllChipLog(before = null) {
    const rows = await ChipLog.findAll({
        where: { kind: { [Op.ne]: 'start' }, ...(before ? { id: { [Op.lt]: before } } : {}) },
        order: [['id', 'DESC']],
        limit: PAGE_SIZE + 1
    });
    const page = rows.slice(0, PAGE_SIZE);
    const users = await User.findAll({ where: { id: page.map(r => r.userId) }, attributes: ['id', 'username'] });
    const names = new Map(users.map(u => [u.id, u.username]));
    return {
        items: page.map(r => ({
            ...toPublic(r), currency: r.currency, username: names.get(r.userId) || `Silinen hesap #${r.userId}`
        })),
        nextBefore: rows.length > PAGE_SIZE ? page[page.length - 1].id : null
    };
}

module.exports = { ensureStartRows, listChipLog, listAllChipLog, PAGE_SIZE };
