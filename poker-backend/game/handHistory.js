// 📊 Biten ellerin kaydı, oyuncu istatistikleri ve el geçmişi sorguları.

const { Op, col, fn } = require('sequelize');
const Hand = require('../models/Hand');
const HandPlayer = require('../models/HandPlayer');
const PlayerStat = require('../models/PlayerStat');
const User = require('../models/User');
const { awardBadges } = require('./badges');

Hand.hasOne(HandPlayer, { as: 'me', foreignKey: 'handId', constraints: false });

const HISTORY_DAYS = 30;
const PAGE_SIZE = 20;

// Sit & Go elleri turnuva fişiyle oynanır; para istatistiğine karışmasın diye ayrı tutulur.
const currencyOf = (table) => table.isSitGo ? 'sitgo' : table.type === 'tournament' ? 'tournament' : 'normal';

async function writeHand(info, record) {
    const hand = await Hand.create({
        ...info,
        smallBlind: record.smallBlind,
        bigBlind: record.bigBlind,
        pot: record.pot,
        showdown: record.showdown,
        board: JSON.stringify(record.board),
        actions: JSON.stringify(record.actions)
    });
    await HandPlayer.bulkCreate(record.players.map(p => ({
        handId: hand.id, userId: p.id, username: p.username,
        cards: JSON.stringify(p.cards), revealed: JSON.stringify(p.revealed),
        hand: p.hand, folded: p.folded, won: p.won, net: p.net
    })));

    for (const p of record.players) {
        const [stat] = await PlayerStat.findOrCreate({ where: { userId: p.id, currency: info.currency } });
        const wentToShowdown = record.showdown && !p.folded;
        stat.hands += 1;
        if (p.won > 0) stat.handsWon += 1;
        if (wentToShowdown) stat.showdowns += 1;
        if (wentToShowdown && p.won > 0) stat.showdownsWon += 1;
        if (p.voluntary) stat.voluntaryHands += 1;
        stat.biggestPot = Math.max(stat.biggestPot, p.won);
        stat.net += p.net;
        await stat.save();
    }
}

// Kayıtlar sırayla yazılır: iki masa aynı anda bitse de istatistikler birbirini ezmez.
// Oyunu bekletmez; hata yalnız o elin geçmişini etkiler. Bu elde kazanılan rozetleri döner.
let queue = Promise.resolve();
function recordHand(table, record) {
    const info = { tableName: table.name || `Masa #${table.id}`, currency: currencyOf(table) };
    queue = queue
        .then(() => writeHand(info, record))
        .then(() => awardBadges(record.players))
        .catch(error => {
            console.error(`[Masa ${table.id}] El geçmişi veya rozetler kaydedilemedi:`, error);
            return [];
        });
    return queue;
}

async function getStats(userId, currency) {
    const stat = await PlayerStat.findOne({ where: { userId, currency } });
    const { hands = 0, handsWon = 0, showdowns = 0, showdownsWon = 0, voluntaryHands = 0, biggestPot = 0, net = 0 } = stat || {};
    return { hands, handsWon, showdowns, showdownsWon, voluntaryHands, biggestPot, net };
}

// Oyuncunun oynadığı eller, yeniden eskiye. before: bu id'den eski eller (sayfalama).
async function listHands(userId, currency, before = null) {
    // Ortak sütun handId; para birimi Hand'de olduğu için iki tabloyu birleştir
    const rows = await Hand.findAll({
        where: { currency, ...(before ? { id: { [Op.lt]: before } } : {}) },
        include: [{ model: HandPlayer, as: 'me', attributes: [], where: { userId }, required: true }],
        order: [['id', 'DESC']],
        limit: PAGE_SIZE + 1,
        subQuery: false
    });
    const hands = rows.slice(0, PAGE_SIZE);
    const players = await HandPlayer.findAll({
        where: { handId: hands.map(h => h.id) },
        order: [['net', 'DESC'], ['userId', 'ASC']]
    });

    return {
        hasMore: rows.length > PAGE_SIZE,
        hands: hands.map(h => ({
            id: h.id,
            playedAt: h.createdAt,
            tableName: h.tableName,
            smallBlind: h.smallBlind,
            bigBlind: h.bigBlind,
            pot: h.pot,
            showdown: h.showdown,
            board: JSON.parse(h.board),
            actions: JSON.parse(h.actions),
            players: players.filter(p => p.handId === h.id).map(p => toPublicPlayer(p, userId))
        }))
    };
}

// Gizlilik: başkasının kartı ancak masada açıldıysa, el adı ancak iki kartı da açıldıysa gider.
function toPublicPlayer(p, viewerId) {
    const cards = JSON.parse(p.cards);
    const revealed = JSON.parse(p.revealed);
    const isMe = p.userId === viewerId;
    return {
        id: p.userId,
        username: p.username,
        isMe,
        cards: isMe ? cards : cards.filter((_, i) => revealed.includes(i)),
        hand: isMe || revealed.length >= 2 ? p.hand : '',
        folded: p.folded,
        won: p.won,
        net: p.net
    };
}

// Haftanın başlangıcı: pazartesi 00:00, Türkiye saati (yıl boyu UTC+3)
const TR_OFFSET = 3 * 60 * 60 * 1000;
const WEEK = 7 * 24 * 60 * 60 * 1000;
function weekStart(now = new Date()) {
    const local = new Date(now.getTime() + TR_OFFSET);
    const daysSinceMonday = (local.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysSinceMonday) - TR_OFFSET);
}

// Verilen aralıkta oynanan ellerin oyuncu başına kâr/zararı, çoktan aza.
async function netBetween(currency, from, to) {
    const rows = await Hand.findAll({
        attributes: [
            [col('me.userId'), 'userId'],
            [fn('SUM', col('me.net')), 'net'],
            [fn('COUNT', col('me.handId')), 'hands']
        ],
        where: { currency, createdAt: { [Op.gte]: from, [Op.lt]: to } },
        include: [{ model: HandPlayer, as: 'me', attributes: [], required: true }],
        group: [col('me.userId')],
        raw: true
    });
    const users = await User.findAll({ where: { id: rows.map(r => r.userId) }, attributes: ['id', 'username'] });
    const names = new Map(users.map(u => [u.id, u.username]));
    return rows
        .filter(r => names.has(r.userId)) // silinen hesaplar listelenmez
        .map(r => ({ id: r.userId, username: names.get(r.userId), net: Number(r.net), hands: Number(r.hands) }))
        .sort((a, b) => b.net - a.net);
}

// 📅 Bu haftanın sıralaması + geçen haftanın birincisi
async function getWeeklyLeaderboard(currency, now = new Date()) {
    const start = weekStart(now);
    const [current, previous] = await Promise.all([
        netBetween(currency, start, new Date(start.getTime() + WEEK)),
        netBetween(currency, new Date(start.getTime() - WEEK), start)
    ]);
    return {
        players: current.slice(0, 20),
        lastWinner: previous.length > 0 && previous[0].net > 0 ? previous[0] : null
    };
}

async function pruneHands(now = new Date()) {
    const cutoff = new Date(now.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
    const newestOld = await Hand.max('id', { where: { createdAt: { [Op.lt]: cutoff } } });
    if (!newestOld) return 0;
    await HandPlayer.destroy({ where: { handId: { [Op.lte]: newestOld } } });
    return Hand.destroy({ where: { id: { [Op.lte]: newestOld } } });
}

module.exports = { recordHand, getStats, listHands, getWeeklyLeaderboard, weekStart, pruneHands, HISTORY_DAYS, PAGE_SIZE };
