const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert');

delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { Hand: Solver } = require('pokersolver');
const { sequelize } = require('../config/db');
const { calculateEquity, score, toInt } = require('../game/equity');
const { recordHand, getWeeklyLeaderboard, weekStart } = require('../game/handHistory');
const { listBadges, awardBadges } = require('../game/badges');
const Hand = require('../models/Hand');
const HandPlayer = require('../models/HandPlayer');
const PlayerStat = require('../models/PlayerStat');
const TournamentEntry = require('../models/TournamentEntry');
const User = require('../models/User');
const Deck = require('../game/Deck');
const PokerTable = require('../game/PokerTable');
const { MockDeck, cards } = require('./mockDeck');

before(() => sequelize.sync());
beforeEach(() => sequelize.truncate());

const solve = (list) => Solver.solve(list.map(c => c.rank + c.suit[0]));
const quick = (list) => { const n = list.map(toInt); return score(n[0], n[1], n.slice(2)); };

test('Hızlı el puanlaması pokersolver ile aynı kazananı bulur', () => {
    const compare = (a, b) => {
        const [x, y] = [solve(a), solve(b)];
        const winners = Solver.winners([x, y]);
        const expected = winners.length === 2 ? 0 : winners[0] === x ? 1 : -1;
        assert.strictEqual(Math.sign(quick(a) - quick(b)), expected, `${x.descr} / ${y.descr}`);
    };
    for (let i = 0; i < 4000; i++) {
        const deck = new Deck();
        const board = Array.from({ length: 5 }, () => deck.draw());
        compare([deck.draw(), deck.draw(), ...board], [deck.draw(), deck.draw(), ...board]);
    }
    // Rastgelede az çıkan türler: her çifti sırayla karşılaştır (güçlüden zayıfa)
    const ordered = [
        ['As', 'Ks', 'Qs', 'Js', 'Ts', '2h', '3d'], ['9h', '8h', '7h', '6h', '5h', 'Ad', 'Ac'],
        ['5c', '4c', '3c', '2c', 'Ac', 'Kd', 'Kh'], ['7s', '7h', '7d', '7c', 'Ks', '2h', '2d'],
        ['7s', '7h', '7d', '7c', 'Qs', 'Qh', '2d'], ['As', 'Ah', 'Ad', 'Ks', 'Kh', 'Kd', '2c'],
        ['2s', '2h', '2d', 'As', 'Ah', '9d', '7c'], ['As', 'Js', '8s', '6s', '2s', 'Ah', 'Ad'],
        ['Ks', 'Qs', '8s', '6s', '2s', '3s', '4h'], ['As', 'Kh', 'Qd', 'Jc', 'Th', '9s', '2c'],
        ['As', '2h', '3d', '4c', '5h', '9s', 'Jc'], ['As', 'Ah', 'Ad', 'Kc', 'Qh', '9s', '2c'],
        ['As', 'Ah', 'Kd', 'Kc', 'Qh', 'Qs', '2c'], ['As', 'Ah', 'Kd', 'Qc', 'Jh', '9s', '2c'],
        ['As', 'Kh', 'Qd', 'Jc', '9h', '7s', '2c']
    ].map(codes => cards(...codes));
    for (let i = 1; i < ordered.length; i++) assert.ok(quick(ordered[i - 1]) > quick(ordered[i]), `sıra ${i}`);
});

test('Kazanma yüzdeleri bilinen değerlerle uyuşur', () => {
    const [aces, kings] = calculateEquity([cards('As', 'Ah'), cards('Kd', 'Kc')], []);
    assert.ok(aces >= 79 && aces <= 84, `AA-KK: ${aces}`);
    assert.strictEqual(aces + kings, 100);

    // Turn: KK'nin 44 karttan yalnız 2'si var (%4,5)
    assert.deepStrictEqual(calculateEquity([cards('As', 'Ah'), cards('Kd', 'Kc')], cards('2h', '7c', '9d', '3s')), [95, 5]);
    // O iki karttan biri görüldüyse şans yarıya iner
    assert.deepStrictEqual(calculateEquity([cards('As', 'Ah'), cards('Kd', 'Kc')], cards('2h', '7c', '9d', '3s'), cards('Ks')), [98, 2]);
    // Masa herkesin eli: pay bölünür; bitmiş masa kesin sonuç
    assert.deepStrictEqual(calculateEquity([cards('2s', '3h'), cards('2d', '3c')], cards('As', 'Kh', 'Qd', 'Jc', 'Th')), [50, 50]);
    assert.deepStrictEqual(calculateEquity([cards('As', 'Ah'), cards('Kd', 'Kc')], cards('2h', '7c', '9d', '3s', 'Kh')), [0, 100]);
});

test('En kalabalık masada bile hesap oyunu bekletmez', () => {
    const deck = new Deck();
    const hands = Array.from({ length: 9 }, () => [deck.draw(), deck.draw()]);
    calculateEquity(hands, []);
    const start = performance.now();
    calculateEquity(hands, []);
    const ms = performance.now() - start;
    assert.ok(ms < 500, `${ms.toFixed(0)} ms`);
});

// p1 KsKd, p2 AsAd; river K → p1 mucizeyle kazanır
const COMEBACK = cards('Ks', 'Kd', 'As', 'Ad', '2h', '7c', '9d', '3s', 'Kh');
function makeTable(t, deal, stacks = [100, 100]) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const table = new PokerTable(1, 6, 10, 20, null, { createDeck: () => new MockDeck(deal) });
    table.type = 'normal';
    table.records = [];
    table.onHandRecorded = (record) => table.records.push(record);
    stacks.forEach((chips, i) => table.addPlayer({ id: i + 1, username: `p${i + 1}`, socketId: `s${i + 1}`, chips }));
    return table;
}
const equities = (table) => table.getPublicState().players.map(p => p.equity);

test('All-in: yüzdeler her kartta güncellenir, el bitince kalkar; çekilenin kartı gizli kalır', async (t) => {
    const deal = cards('Ks', 'Kd', 'As', 'Ad', 'Qs', 'Qd', '2h', '7c', '9d', '3s', 'Kh');
    const table = makeTable(t, deal, [100, 100, 100]);
    table.startGame();
    assert.deepStrictEqual(equities(table), [null, null, null]);
    table.handleAction(1, 'raise', 100);
    table.handleAction(2, 'call');
    assert.deepStrictEqual(equities(table), [null, null, null], 'bahis sürerken yüzde yok');
    table.handleAction(3, 'fold');

    let state = table.getPublicState();
    assert.deepStrictEqual(state.players.map(p => p.revealedCards.length), [2, 2, 0]);
    assert.strictEqual(state.players[2].equity, null);
    for (let i = 0; i < 2; i++) t.mock.timers.tick(5000);
    assert.strictEqual(table.gameState, 'turn');
    assert.deepStrictEqual(equities(table), [5, 95, null]);
    t.mock.timers.tick(5000);
    assert.deepStrictEqual(equities(table), [100, 0, null]);
    t.mock.timers.tick(5000);
    assert.strictEqual(table.gameState, 'finished');
    assert.deepStrictEqual(equities(table), [null, null, null]);
    assert.deepStrictEqual(table.winners, ['p1']);
    assert.deepStrictEqual(table.showMuckDeciders, [3], 'yalnız çekilen karar verir');
});

test('River’da all-in: kart gelmeyeceği için kaybeden yine göstermeyebilir', (t) => {
    const table = makeTable(t, COMEBACK);
    table.startGame();
    table.handleAction(1, 'call');
    table.handleAction(2, 'check');
    for (let i = 0; i < 2; i++) { table.handleAction(2, 'check'); table.handleAction(1, 'check'); }
    assert.strictEqual(table.gameState, 'river');
    table.handleAction(2, 'raise', 80);
    table.handleAction(1, 'call');
    assert.strictEqual(table.gameState, 'finished');
    assert.deepStrictEqual(table.showMuckDeciders, [2]);
});

const earnedIds = async (id) => (await listBadges(id)).filter(b => b.earnedAt).map(b => b.id);

test('Rozetler: elden kazanılır, bir kez verilir', async (t) => {
    const table = makeTable(t, COMEBACK);
    table.startGame();
    table.handleAction(1, 'raise', 100);
    table.handleAction(2, 'call');
    for (let i = 0; i < 4; i++) t.mock.timers.tick(5000);
    t.mock.timers.tick(PokerTable.SHOW_MUCK_DURATION);
    t.mock.timers.tick(PokerTable.NEXT_HAND_DELAY);
    assert.strictEqual(table.records.length, 1);
    t.mock.timers.reset();

    const earned = await recordHand(table, table.records[0]);
    assert.deepStrictEqual(earned.map(e => [e.username, e.badges.map(b => b.id)]), [
        ['p1', ['first-hand', 'first-win', 'all-in-win', 'comeback']],
        ['p2', ['first-hand']]
    ]);
    assert.deepStrictEqual(await recordHand(table, table.records[0]), [], 'aynı rozet yeniden duyurulmaz');
    assert.deepStrictEqual(await earnedIds(1), ['first-hand', 'first-win', 'all-in-win', 'comeback']);
});

test('Rozetler: toplamlar çip türleri arasında toplanır, turnuva ve el türü sayılır', async () => {
    await PlayerStat.bulkCreate([
        { userId: 1, currency: 'normal', hands: 60, handsWon: 40, showdownsWon: 5 },
        { userId: 1, currency: 'sitgo', hands: 40, handsWon: 20, showdownsWon: 5 }
    ]);
    await TournamentEntry.create({ tournamentId: 1, userId: 1, username: 'p1', currency: 'chips', entryFee: 1, place: 1 });
    const player = { id: 1, username: 'p1' };
    const [both] = await Promise.all([awardBadges([player]), awardBadges([player])]);
    assert.deepStrictEqual(both[0].badges.map(b => b.id), ['first-hand', 'hands-100', 'first-win', 'no-showdown-50', 'tournament-1']);
    const [royal] = await awardBadges([{ ...player, won: 10, hand: 'Royal Flush' }]);
    assert.deepStrictEqual(royal.badges.map(b => b.id), ['straight-flush', 'royal-flush']);
    assert.deepStrictEqual(await awardBadges([{ ...player, won: 0, hand: "Full House, A's over K's" }]), [], 'kaybeden alamaz');
});

test('Hafta pazartesi 00:00’da (Türkiye) başlar', () => {
    const start = (iso) => weekStart(new Date(iso)).toISOString();
    assert.strictEqual(start('2026-12-28T12:00:00Z'), '2026-12-27T21:00:00.000Z');
    assert.strictEqual(start('2026-12-27T21:00:00Z'), '2026-12-27T21:00:00.000Z');
    assert.strictEqual(start('2026-12-27T20:59:59Z'), '2026-12-20T21:00:00.000Z', 'pazar gecesi hâlâ eski hafta');
});

test('Haftalık tablo: yalnız bu haftanın, seçilen çip türünün elleri; silinen hesap yok', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    for (const id of [1, 2]) await User.create({ id, username: `yeni-ad-${id}`, password: 'x', isApproved: true });
    let handId = 0;
    const play = async (when, currency, nets) => {
        handId++;
        await Hand.create({ id: handId, tableName: 'm', currency, smallBlind: 1, bigBlind: 2, pot: 1, showdown: false, board: '[]', actions: '[]', createdAt: new Date(when) });
        await HandPlayer.bulkCreate(Object.entries(nets).map(([userId, net]) => (
            { handId, userId: Number(userId), username: 'eski', cards: '[]', revealed: '[]', hand: '', folded: false, won: 0, net })));
    };
    await play('2026-12-28T10:00:00Z', 'normal', { 1: 50, 2: -50 });
    await play('2026-12-29T10:00:00Z', 'normal', { 1: -80, 2: 30, 9: 50 });
    await play('2026-12-29T10:00:00Z', 'tournament', { 1: 999 });
    await play('2026-12-27T10:00:00Z', 'normal', { 1: 70, 2: -70 }); // geçen hafta

    assert.deepStrictEqual(await getWeeklyLeaderboard('normal', now), {
        players: [{ id: 2, username: 'yeni-ad-2', net: -20, hands: 2 }, { id: 1, username: 'yeni-ad-1', net: -30, hands: 2 }],
        lastWinner: { id: 1, username: 'yeni-ad-1', net: 70, hands: 1 }
    });
    assert.deepStrictEqual(await getWeeklyLeaderboard('normal', new Date('2027-02-01T12:00:00Z')), { players: [], lastWinner: null });
});
