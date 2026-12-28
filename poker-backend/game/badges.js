// 🎖️ Başarı rozetleri: tanımlar, kazanma ve listeleme.

const Badge = require('../models/Badge');
const PlayerStat = require('../models/PlayerStat');
const TournamentEntry = require('../models/TournamentEntry');
const { COMEBACK_PERCENT } = require('./equity');


// earned({ stats, wins, hand }): stats = tüm çip türlerinin toplamı, wins = Sit & Go birincilikleri,
// hand = az önce biten eldeki oyuncu kaydı (turnuva sonunda boş nesne).
const wonWith = (...names) => ({ hand }) => hand.won > 0 && names.some(n => (hand.hand || '').startsWith(n));
const BADGES = [
    { id: 'first-hand', icon: '🎬', name: 'İlk Adım', description: 'İlk elini oyna', earned: ({ stats }) => stats.hands >= 1 },
    { id: 'hands-100', icon: '💯', name: 'Yüzler Kulübü', description: '100 el oyna', earned: ({ stats }) => stats.hands >= 100 },
    { id: 'hands-1000', icon: '🏛️', name: 'Müdavim', description: '1000 el oyna', earned: ({ stats }) => stats.hands >= 1000 },
    { id: 'first-win', icon: '✌️', name: 'İlk Zafer', description: 'Bir el kazan', earned: ({ stats }) => stats.handsWon >= 1 },
    { id: 'wins-100', icon: '🦈', name: 'Köpekbalığı', description: '100 el kazan', earned: ({ stats }) => stats.handsWon >= 100 },
    { id: 'no-showdown-50', icon: '🎭', name: 'Poker Suratı', description: 'Rakipler çekildiği için 50 el kazan', earned: ({ stats }) => stats.handsWon - stats.showdownsWon >= 50 },
    { id: 'all-in-win', icon: '🔥', name: 'Cesur Yürek', description: 'All-in olduğun bir eli kart açarak kazan', earned: ({ hand }) => !!hand.allIn && hand.won > 0 && !!hand.hand },
    { id: 'comeback', icon: '🍀', name: 'Mucize', description: `All-in'de şansın %${COMEBACK_PERCENT} veya altına düşmüşken kazan`, earned: ({ hand }) => !!hand.comeback },
    { id: 'full-house', icon: '🏠', name: 'Dolu Ev', description: 'Full house ile kazan', earned: wonWith('Full House') },
    { id: 'quads', icon: '🎰', name: 'Dörtlü', description: 'Kare ile kazan', earned: wonWith('Four of a Kind') },
    { id: 'straight-flush', icon: '🌈', name: 'Renk Cümbüşü', description: 'Straight flush ile kazan', earned: wonWith('Straight Flush', 'Royal Flush') },
    { id: 'royal-flush', icon: '👑', name: 'Kraliyet', description: 'Royal flush ile kazan', earned: wonWith('Royal Flush') },
    { id: 'tournament-1', icon: '🏆', name: 'Şampiyon', description: 'Bir Sit & Go kazan', earned: ({ wins }) => wins >= 1 },
    { id: 'tournament-5', icon: '🐐', name: 'Efsane', description: '5 Sit & Go kazan', earned: ({ wins }) => wins >= 5 }
];

async function award(players) {
    const userId = players.map(p => p.id);
    const [stats, victories, owned] = await Promise.all([
        PlayerStat.findAll({ where: { userId } }),
        TournamentEntry.findAll({ where: { userId, place: 1 }, attributes: ['userId'] }),
        Badge.findAll({ where: { userId } })
    ]);
    const has = new Set(owned.map(b => `${b.userId}:${b.badge}`));

    const earned = players.map(hand => {
        const mine = stats.filter(s => s.userId === hand.id);
        const sum = (field) => mine.reduce((total, s) => total + s[field], 0);
        const context = {
            hand,
            wins: victories.filter(v => v.userId === hand.id).length,
            stats: { hands: sum('hands'), handsWon: sum('handsWon'), showdownsWon: sum('showdownsWon') }
        };
        return {
            userId: hand.id,
            username: hand.username,
            badges: BADGES.filter(b => !has.has(`${hand.id}:${b.id}`) && b.earned(context))
        };
    }).filter(e => e.badges.length > 0);

    await Badge.bulkCreate(
        earned.flatMap(e => e.badges.map(b => ({ userId: e.userId, badge: b.id }))),
        { ignoreDuplicates: true }
    );
    return earned.map(e => ({ ...e, badges: e.badges.map(({ id, icon, name }) => ({ id, icon, name })) }));
}

// Yeni kazanılan rozetleri kaydeder ve döner. players: [{ id, username, ...el kaydı }].
// Sırayla çalışır: aynı rozet iki kez duyurulmasın.
let queue = Promise.resolve();
function awardBadges(players) {
    const result = queue.then(() => award(players));
    queue = result.catch(() => {});
    return result;
}

// Tüm rozetler; kazanılmayanlarda earnedAt null.
async function listBadges(userId) {
    const owned = new Map((await Badge.findAll({ where: { userId } })).map(b => [b.badge, b.createdAt]));
    return BADGES.map(({ id, icon, name, description }) => ({ id, icon, name, description, earnedAt: owned.get(id) || null }));
}

module.exports = { awardBadges, listBadges };
