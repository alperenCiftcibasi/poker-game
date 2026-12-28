const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert');

// Gerçek veritabanına ASLA dokunma: bellek içi SQLite.
delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { sequelize } = require('../config/db');
const { recordHand, getStats, listHands, pruneHands, PAGE_SIZE } = require('../game/handHistory');
const Hand = require('../models/Hand');
const HandPlayer = require('../models/HandPlayer');
const PokerTable = require('../game/PokerTable');
const { MockDeck, cards } = require('./mockDeck');

before(() => sequelize.sync());
beforeEach(() => sequelize.truncate());

// p1: AsAd, p2: KsKd, p3: QsQd
const DEAL_3P = cards('As', 'Ad', 'Ks', 'Kd', 'Qs', 'Qd', '2h', '7c', '9d', '3s', '5c');

function makeTable(t, stacks, { type = 'normal' } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const table = new PokerTable(1, 6, 10, 20, null, { createDeck: () => new MockDeck(DEAL_3P) });
    table.type = type;
    table.name = 'Test Masası';
    table.records = [];
    table.onHandRecorded = (record) => table.records.push(record);
    stacks.forEach((chips, i) => table.addPlayer({ id: i + 1, username: `p${i + 1}`, socketId: `s${i + 1}`, chips }));
    return table;
}
const closeWindow = (t) => t.mock.timers.tick(PokerTable.SHOW_MUCK_DURATION);
const runout = (t) => { for (let i = 0; i < 4; i++) t.mock.timers.tick(5000); };

// p1 100 ile all-in, p2 görür, p3 fold → p1 kazanır (pot 100+100)
function playShowdown(t, options) {
    const table = makeTable(t, [100, 500, 500], options);
    table.startGame();
    table.handleAction(1, 'raise', 100);
    table.handleAction(2, 'call');
    table.handleAction(3, 'fold');
    runout(t);
    return table;
}

test('El kaydı pencere kapanınca bir kez üretilir; net toplamı sıfırdır', (t) => {
    const table = playShowdown(t);
    assert.strictEqual(table.records.length, 0, 'gösterme kararı beklenirken kayıt kesinleşmez');
    table.showMuckDecision(2, true);
    closeWindow(t);
    t.mock.timers.tick(PokerTable.NEXT_HAND_DELAY);
    assert.strictEqual(table.records.length, 1);

    const [record] = table.records;
    assert.strictEqual(record.showdown, true);
    assert.strictEqual(record.pot, 220);
    assert.strictEqual(record.board.length, 5);
    assert.deepStrictEqual(record.players.map(p => p.net), [120, -100, -20]);
    assert.deepStrictEqual(record.players.map(p => p.revealed.length), [2, 2, 0]);
    assert.deepStrictEqual(record.players.map(p => p.voluntary), [true, true, false], 'blind gönüllü sayılmaz');
    assert.deepStrictEqual(record.actions.map(a => a.action), ['sb', 'bb', 'raise', 'call', 'fold']);
    assert.strictEqual(record.actions[2].allIn, true);
});

test('Masa kapatılırsa bitmiş el kaydedilir, yarım kalan el kaydedilmez', (t) => {
    const finished = playShowdown(t);
    finished.destroy();
    assert.strictEqual(finished.records.length, 1);

    const running = new PokerTable(2, 6, 10, 20, null);
    let records = 0;
    running.onHandRecorded = () => records++;
    [1, 2].forEach(id => running.addPlayer({ id, username: `p${id}`, socketId: 's', chips: 100 }));
    running.startGame();
    running.destroy();
    assert.strictEqual(records, 0);
});

test('Geçmişte rakibin açılmayan kartı ve eli asla gönderilmez', async (t) => {
    // Bahis river'da bitiyor (all-in'de herkesin kartı açılırdı): p2 kaybeder, göstermeyebilir
    const table = makeTable(t, [500, 500, 500]);
    table.startGame();
    table.handleAction(1, 'call');
    table.handleAction(2, 'call');
    table.handleAction(3, 'check');
    table.handleAction(2, 'check');
    table.handleAction(3, 'fold');
    table.handleAction(1, 'check');
    for (let i = 0; i < 2; i++) { table.handleAction(2, 'check'); table.handleAction(1, 'check'); }
    assert.strictEqual(table.gameState, 'finished');
    closeWindow(t); // p2 göstermedi
    await recordHand(table, table.records[0]);

    const view = async (userId) => {
        const { hands } = await listHands(userId, 'normal');
        return Object.fromEntries(hands[0].players.map(p => [p.id, p]));
    };
    const p1 = await view(1);
    assert.strictEqual(p1[1].cards.length, 2);
    assert.deepStrictEqual([p1[2].cards, p1[2].hand], [[], '']);
    assert.deepStrictEqual([p1[3].cards, p1[3].hand], [[], '']);

    const p2 = await view(2);
    assert.strictEqual(p2[2].cards.length, 2, 'kendi kartını görür');
    assert.strictEqual(p2[1].cards.length, 2, 'kazananın kartları açıldı');
    assert.deepStrictEqual((await listHands(99, 'normal')).hands, [], 'elde olmayan göremez');
});

test('İstatistikler birikir; turnuva ayrı tutulur', async (t) => {
    const table = playShowdown(t);
    closeWindow(t);
    const [record] = table.records;
    // Aynı anda biten eller birbirini ezmemeli
    await Promise.all([recordHand(table, record), recordHand(table, record), recordHand({ id: 2, type: 'tournament' }, record)]);

    assert.deepStrictEqual(await getStats(1, 'normal'), {
        hands: 2, handsWon: 2, showdowns: 2, showdownsWon: 2, voluntaryHands: 2, biggestPot: 220, net: 240
    });
    assert.deepStrictEqual(await getStats(3, 'normal'), {
        hands: 2, handsWon: 0, showdowns: 0, showdownsWon: 0, voluntaryHands: 0, biggestPot: 0, net: -40
    });
    assert.strictEqual((await getStats(1, 'tournament')).hands, 1);
    assert.strictEqual((await getStats(99, 'normal')).hands, 0);
    assert.strictEqual((await listHands(1, 'normal')).hands.length, 2);
});

test('Sayfalama ve eski ellerin temizliği', async (t) => {
    const table = playShowdown(t);
    closeWindow(t);
    for (let i = 0; i < PAGE_SIZE + 3; i++) await recordHand(table, table.records[0]);

    const first = await listHands(1, 'normal');
    assert.deepStrictEqual([first.hands.length, first.hasMore], [PAGE_SIZE, true]);
    const second = await listHands(1, 'normal', first.hands.at(-1).id);
    assert.deepStrictEqual([second.hands.length, second.hasMore], [3, false]);

    const oldId = second.hands.at(-1).id;
    await sequelize.query('UPDATE Hands SET createdAt = ? WHERE id = ?', { replacements: ['2020-01-01 00:00:00.000 +00:00', oldId] });
    assert.strictEqual(await pruneHands(), 1);
    assert.strictEqual(await Hand.count(), PAGE_SIZE + 2);
    assert.strictEqual(await HandPlayer.count({ where: { handId: oldId } }), 0);
    assert.strictEqual((await getStats(1, 'normal')).hands, PAGE_SIZE + 3, 'istatistik silinmez');
});
