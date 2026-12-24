const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert');

// Gerçek veritabanına ASLA dokunma: bellek içi SQLite.
delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { sequelize } = require('../config/db');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const PokerTable = require('../game/PokerTable');
const { SHOW_MUCK_DURATION, NEXT_HAND_DELAY } = PokerTable;
const { activeTables } = require('../game/tableRegistry');
const { seatOrQueue } = require('../game/seating');
const { persistTable, adjustBalance, chargeTreat } = require('../game/bankroll');
const { startTournament, finishTournament, refundTournament, recoverTournaments, getTournamentStats } = require('../game/tournamentStore');
const { payouts, levelMultiplier, rankEliminated } = require('../game/sitgo');
const { MockDeck, cards } = require('./mockDeck');

const FEE = 500;
const STACK = 1500;
const DEAL_3P = cards('As', 'Ad', 'Ks', 'Kd', 'Qs', 'Qd', '2h', '7c', '9d', '3s', '5c');

before(() => sequelize.sync());
beforeEach(async () => {
    for (const table of activeTables.values()) table.destroy();
    activeTables.clear();
    await sequelize.truncate();
});

const balance = async (id, col = 'chips') => (await User.findByPk(id))[col];

function openSitGo(id = 1, { maxPlayers = 6, type = 'normal' } = {}) {
    const table = new PokerTable(String(id), maxPlayers, 10, 20, null, { createDeck: () => new MockDeck(DEAL_3P) });
    table.type = type;
    table.configureSitGo({ entryFee: FEE, startingStack: STACK, levelMinutes: 5 });
    table.events = [];
    table.onTournamentEvent = (e) => table.events.push(e);
    activeTables.set(String(id), table);
    return table;
}
const register = (table, id) =>
    seatOrQueue({ table, user: { id, username: `u${id}` }, socketId: `s${id}`, buyIn: undefined });

async function setup(count, { chips = 3000, ...options } = {}) {
    const table = openSitGo(1, options);
    for (let id = 1; id <= count; id++) {
        await User.create({ id, username: `u${id}`, password: 'x', chips, tournamentChips: 0 });
        assert.strictEqual((await register(table, id)).success, true);
    }
    return table;
}
// Sahte saat DB işlemlerini durdurmasın diye yalnız motor oynanırken açılır
const freeze = (t) => t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
const nextHand = (t) => { t.mock.timers.tick(SHOW_MUCK_DURATION); t.mock.timers.tick(NEXT_HAND_DELAY); };
const runout = (t) => { for (let i = 0; i < 3; i++) t.mock.timers.tick(5000); };
const act = (table, action, amount) => {
    const result = table.handleAction(table.players[table.currentTurnIndex].id, action, amount);
    assert.strictEqual(result.success, true, result.message);
};
// Başlatmadan sonra zamanlayıcıları sahte saate taşımak için eli yeniden kur
function takeOver(t, table) {
    table.clearTurnTimer();
    freeze(t);
    table.tournament.startedAt = Date.now();
    table.startTurnTimer();
}

test('Ödül dağılımı ve seviyeler', () => {
    assert.deepStrictEqual(payouts(2, 1000), [1000]);
    assert.deepStrictEqual(payouts(5, 501), [326, 175]);
    assert.deepStrictEqual(payouts(9, 999), [501, 299, 199]);
    for (let n = 2; n <= 9; n++) assert.strictEqual(payouts(n, 777).reduce((a, b) => a + b), 777);
    for (let l = 1; l < 20; l++) assert.ok(levelMultiplier(l) > levelMultiplier(l - 1));
});

test('Aynı elde elenenler: çekilen önde, sonra ele çok çiple başlayan', () => {
    const order = rankEliminated([
        { id: 1, chips: 0, handStartChips: 100 }, { id: 2, chips: 0, handStartChips: 900 }, { id: 3, chips: 50, handStartChips: 50 }
    ]);
    assert.deepStrictEqual(order.map(p => p.id), [3, 2, 1]);
});

test('Kayıt ücretsizdir; ücret başlarken bir kez alınır, fişler paraya karışmaz', async () => {
    const table = await setup(3);
    assert.strictEqual(await balance(1), 3000);
    assert.strictEqual(table.getPublicState().tournament.prizePool, 1500);

    const results = await Promise.all([startTournament(table), startTournament(table)]);
    assert.deepStrictEqual(results.map(r => r.success), [true, false], 'çift tıklama iki kez başlatmaz');
    assert.strictEqual(table.gameState, 'pre-flop');
    await persistTable(table);
    for (const id of [1, 2, 3]) assert.strictEqual(await balance(id), 2500);

    // Sürerken: kayıt, çip ekleme, mola ve ayar değişikliği yok
    await User.create({ id: 4, username: 'u4', password: 'x', chips: 3000 });
    assert.strictEqual((await register(table, 4)).success, false);
    assert.strictEqual(table.topUp(1, 100).success, false);
    assert.strictEqual(table.setSitOut(1, true).success, false);
    assert.strictEqual(table.proposeSettingChange(1, 'bigBlind', 50).success, false);
});

test('Bakiyesi yetmeyen kaydolamaz; kayıttan sonra harcayan başlangıçta elenir', async () => {
    const table = await setup(2, { chips: 520 });
    await User.create({ id: 3, username: 'u3', password: 'x', chips: 499 });
    assert.strictEqual((await register(table, 3)).success, false);

    assert.strictEqual((await chargeTreat(1, 50)).success, true); // 470 kaldı
    const result = await startTournament(table);
    assert.strictEqual(result.success, false);
    assert.strictEqual(table.tournamentStatus, 'registering');
    assert.deepStrictEqual([await balance(1), await balance(2)], [470, 520]);
    assert.strictEqual(await Tournament.count(), 0);
});

test('Ismarlama turnuva fişinden ödenemez', async () => {
    const table = await setup(2, { chips: 520 });
    await startTournament(table); // kasada 20 kaldı, önünde ~1500 fiş var
    assert.strictEqual((await chargeTreat(1, 50)).success, false);
    assert.strictEqual(await balance(1), 20);
});

test('Uçtan uca: eleme, derece, ödül; masa yeniden kayda açılır', async (t) => {
    const table = await setup(3);
    await startTournament(table);
    takeOver(t, table);

    act(table, 'raise', STACK); // u1 (AA)
    act(table, 'call');         // u2 (KK)
    act(table, 'fold');         // u3
    runout(t);
    nextHand(t);
    assert.deepStrictEqual(table.players.map(p => p.id), [1, 3], 'u2 elendi');
    assert.strictEqual(table.gameState, 'pre-flop', 'oyun sürüyor');

    // Heads-up: u3 all-in, u1 görür. Dağıtım sırası gereği ilk koltuk (u1) AA alır.
    act(table, 'raise', 5000);
    act(table, 'call');
    runout(t);
    nextHand(t);
    t.mock.timers.reset();

    const finished = table.events.find(e => e.type === 'finished');
    assert.deepStrictEqual(finished.places.map(p => [p.id, p.place, p.prize]), [[1, 1, 1500], [3, 2, 0], [2, 3, 0]]);
    assert.deepStrictEqual([table.tournamentStatus, table.players.length, table.gameState], ['registering', 0, 'waiting']);
    assert.strictEqual(table.bigBlind, 20);

    const settle = { id: finished.id, currency: 'chips', places: finished.places };
    assert.deepStrictEqual(await Promise.all([finishTournament(settle), finishTournament(settle)]), [true, false], 'iki kez ödenmez');
    assert.strictEqual(await refundTournament(finished.id), false, 'biten turnuva iade edilmez');
    assert.deepStrictEqual([await balance(1), await balance(2), await balance(3)], [4000, 2500, 2500]);
    assert.deepStrictEqual(await getTournamentStats(1), [{ currency: 'normal', played: 1, wins: 1, prizes: 1500, fees: 500 }]);
    assert.strictEqual((await register(table, 1)).success, true);
});

test('Ödül, kazanan başka masaya oturduysa da kaybolmaz', async () => {
    const table = await setup(2);
    await startTournament(table);
    const { id } = table.tournament;
    table.players = []; // turnuva bitti, u1 hemen normal masaya geçti
    table.tournament = null;
    const cash = new PokerTable('2', 6, 10, 20, null);
    activeTables.set('2', cash);
    await seatOrQueue({ table: cash, user: { id: 1, username: 'u1' }, socketId: 's', buyIn: 1000 });

    await finishTournament({ id, currency: 'chips', places: [{ id: 1, place: 1, prize: 1000 }, { id: 2, place: 2, prize: 0 }] });
    assert.strictEqual(await balance(1), 3500);
    await persistTable(cash);
    assert.strictEqual(await balance(1), 3500, 'koltuk kaydı ödülü ezmez');
});

test('Blind yalnız el başında, geçen süreye göre artar', async (t) => {
    const table = await setup(3);
    await startTournament(table);
    takeOver(t, table);
    table.clearTurnTimer();
    t.mock.timers.tick(5 * 60 * 1000 + 1000);
    assert.strictEqual(table.bigBlind, 20, 'süren el etkilenmez');
    act(table, 'fold');
    act(table, 'fold');
    nextHand(t);
    assert.deepStrictEqual([table.smallBlind, table.bigBlind], [20, 40]);
    assert.strictEqual(table.players[table.bbIndex].currentBet, 40);
    assert.ok(table.events.some(e => e.type === 'level' && e.level === 2));
    assert.strictEqual(table.getPublicState().tournament.level, 2);
});

test('Bağlantısı kopan masada kalır ve sırası kısa sürer; çekilen elenir', async (t) => {
    const table = await setup(3);
    await startTournament(table);
    takeOver(t, table);
    table.markDisconnected(2);
    act(table, 'fold'); // u1
    t.mock.timers.tick(5000); // u2'nin kısa süresi doldu → fold
    assert.strictEqual(table.gameState, 'finished');
    table.togglePendingLeave(1); // u1 çekiliyor
    nextHand(t);
    assert.deepStrictEqual(table.players.map(p => p.id), [2, 3]);
    assert.deepStrictEqual(table.events.filter(e => e.type === 'eliminated').map(e => [e.id, e.place]), [[1, 3]]);
});

test('Son iki kişi birlikte çekilirse çok fişi olan birinci olur', async (t) => {
    const table = await setup(2);
    await startTournament(table);
    takeOver(t, table);
    act(table, 'fold'); // u1 SB kaybetti
    table.togglePendingLeave(1);
    table.togglePendingLeave(2);
    nextHand(t);
    const { places } = table.events.find(e => e.type === 'finished');
    assert.deepStrictEqual(places.map(p => [p.id, p.place, p.prize]), [[2, 1, 1000], [1, 2, 0]]);
});

test('Sunucu yarıda kapanırsa açılışta herkese iade; yeni turnuvaya dokunmaz', async () => {
    const table = await setup(3, { type: 'tournament', chips: 3000 }).catch(() => null);
    assert.strictEqual(table, null, 'turnuva çipi olmayan kaydolamaz');
    activeTables.clear();
    await sequelize.truncate();

    const running = await setup(3);
    await startTournament(running);
    assert.strictEqual(await recoverTournaments(new Date(Date.now() - 60000)), 0, 'bu süreçte başlayan turnuva');
    running.destroy();
    activeTables.clear(); // çökme: bellek gitti

    const later = new Date(Date.now() + 1000);
    assert.strictEqual(await recoverTournaments(later), 1);
    assert.strictEqual(await recoverTournaments(later), 0);
    for (const id of [1, 2, 3]) assert.strictEqual(await balance(id), 3000);
    assert.deepStrictEqual(await getTournamentStats(1), [], 'iptal edilen istatistiğe girmez');
});

test('Deploy: yeni sunucunun iadesini eski sunucunun el sonu kaydı ezmez', async () => {
    const table = await setup(2);
    await startTournament(table);
    await User.increment('chips', { by: FEE, where: { id: 1 } }); // başka süreç iade etti
    await persistTable(table);
    assert.strictEqual(await balance(1), 3000);
});

test('Admin çip eklemesi turnuva sürerken korunur', async () => {
    const table = await setup(2);
    await startTournament(table);
    assert.deepStrictEqual(await adjustBalance(1, 'chips', 1000), { success: true, balance: 3500 });
    await persistTable(table);
    assert.strictEqual(await balance(1), 3500);
});

test('Buton sahibi elenince buton soluna geçer', async (t) => {
    const table = await setup(3);
    await startTournament(table);
    takeOver(t, table);
    assert.strictEqual(table.dealerId, 1);
    act(table, 'fold');
    act(table, 'fold');
    nextHand(t);
    assert.strictEqual(table.dealerId, 2);
    table.togglePendingLeave(2); // buton sahibi çekiliyor
    act(table, 'fold');
    act(table, 'fold');
    nextHand(t);
    assert.strictEqual(table.dealerId, 3);
});
