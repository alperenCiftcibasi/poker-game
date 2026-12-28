const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');

delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-anahtari';
process.env.RENDER = 'true'; // gerçek IP cf-connecting-ip başlığından okunur

const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { sequelize } = require('../config/db');
const User = require('../models/User');
const { resolveSession } = require('../middleware/session');
// Rotalar bütün modelleri yükler; sync()'ten önce gelmeli ki tabloları oluşsun
const authRoutes = require('../routes/auth');
const adminRoutes = require('../routes/admin');

const closed = []; // [kullanıcı odası, açık bırakılan soket]
const io = {
    in: (room) => ({
        except: (id) => ({ disconnectSockets: () => closed.push([room, id]) }),
        disconnectSockets: () => closed.push([room, null])
    })
};
const PASSWORD = 'dogru-sifre-1';
let server, base, ip = 0, hash;

before(async () => {
    await sequelize.sync();
    hash = await bcrypt.hash(PASSWORD, 4);
    const app = express().use(express.json());
    app.set('io', io);
    app.use('/auth', authRoutes);
    app.use('/admin', adminRoutes);
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(async () => {
    ip++; // her test ayrı istemci: hız sınırları karışmasın
    closed.length = 0;
    await sequelize.truncate();
    await User.create({ id: 1, username: 'yonetici', password: hash, isAdmin: true, isApproved: true });
    await User.create({ id: 2, username: 'oyuncu', password: hash, isApproved: true });
});

async function call(method, path, { body, token, from = `10.0.0.${ip}` } = {}) {
    const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': from, ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
}
const login = (username, password = PASSWORD, options) => call('POST', '/auth/login', { body: { username, password }, ...options });

test('Kayıt: zayıf şifre ve geçersiz ad reddedilir', async () => {
    const register = (username, password) => call('POST', '/auth/register', { body: { username, password } });
    for (const [name, password] of [
        ['yeni', '1234567'], ['yeni', 'admin123'], ['yeni', 'aaaaaaaaaa'], ['yenioyuncu', 'YeniOyuncu'],
        ['yeni', undefined], ['yeni', 12345678], ['yeni', 'ş'.repeat(40)], ['', 'guzel-sifre'], ['  a ', 'guzel-sifre'], [{ a: 1 }, 'guzel-sifre']
    ]) {
        assert.strictEqual((await register(name, password)).status, 400, `${JSON.stringify(name)} / ${password}`);
    }
    assert.strictEqual((await register(' yeni ', 'guzel-sifre')).status, 201);
    assert.ok(await User.findOne({ where: { username: 'yeni' } }));
});

test('Eski kısa şifreli hesap girebilmeye devam eder', async () => {
    await User.update({ password: await bcrypt.hash('1234', 4) }, { where: { id: 2 } });
    assert.strictEqual((await login('oyuncu', '1234')).status, 200);
    assert.strictEqual((await login('oyuncu ', '1234')).status, 200, 'sondaki boşluk engel değil');
    assert.strictEqual((await login({ a: 1 }, '1234')).status, 400);
});

test('Şifre değişince eski oturumlar kapanır, işlemi yapan cihaz açık kalır', async () => {
    const [phone, laptop] = [(await login('oyuncu')).token, (await login('oyuncu')).token];
    const change = (token, body) => call('POST', '/auth/change-password', { token, body: { currentPassword: PASSWORD, ...body } });

    assert.strictEqual((await change(laptop, { newPassword: 'kisa' })).status, 400);
    assert.ok(await resolveSession(phone), 'başarısız deneme kimseyi çıkarmaz');

    const result = await change(laptop, { newPassword: 'yepyeni-sifre', socketId: 'soket-1' });
    assert.strictEqual(result.status, 200);
    assert.deepStrictEqual(closed, [['user_2', 'soket-1']]);
    assert.strictEqual((await call('GET', '/auth/me', { token: phone })).status, 401);
    assert.strictEqual((await call('GET', '/auth/me', { token: laptop })).status, 401);
    assert.strictEqual((await call('GET', '/auth/me', { token: result.token })).status, 200);
});

test('Sürüm taşımayan eski tokenlar şifre değişene kadar geçerlidir', async () => {
    const old = jwt.sign({ id: 2, username: 'oyuncu' }, process.env.JWT_SECRET);
    assert.strictEqual((await resolveSession(old)).id, 2);
    await User.update({ tokenVersion: 1 }, { where: { id: 2 } });
    assert.strictEqual(await resolveSession(old), null);
    assert.strictEqual(await resolveSession('bozuk'), null);
});

test('Silinen hesabın oturumu hemen kapanır; admin yetkisi veritabanından okunur', async () => {
    const [admin, player] = [(await login('yonetici')).token, (await login('oyuncu')).token];
    assert.strictEqual((await call('DELETE', '/admin/user/1', { token: player })).status, 403);
    assert.strictEqual((await call('DELETE', '/admin/user/2', { token: admin })).status, 200);
    assert.deepStrictEqual(closed, [['user_2', null]]);
    assert.strictEqual((await call('GET', '/auth/me', { token: player })).status, 401);

    await User.update({ isAdmin: false }, { where: { id: 1 } });
    assert.strictEqual((await call('DELETE', '/admin/user/1', { token: admin })).status, 403);
});

test('Şifre sıfırlama: geçici şifre yalnız yeni şifre belirlemeye yarar', async () => {
    const [admin, player] = [(await login('yonetici')).token, (await login('oyuncu')).token];
    const reset = (token, userId) => call('POST', '/admin/reset-password', { token, body: { userId } });
    assert.strictEqual((await reset(player, 1)).status, 403);
    assert.strictEqual((await reset(admin, 1)).status, 400, 'kendi şifresini sıfırlayamaz');
    assert.strictEqual((await reset(admin, 99)).status, 404);

    const { status, temporaryPassword: temp } = await reset(admin, 2);
    assert.strictEqual(status, 200);
    assert.deepStrictEqual(closed, [['user_2', null]]);
    assert.strictEqual((await call('GET', '/auth/me', { token: player })).status, 401);
    assert.strictEqual((await login('oyuncu')).status, 400, 'eski şifre artık geçmez');

    const complete = (newPassword) => call('POST', '/auth/login', { body: { username: 'oyuncu', password: temp, newPassword } });
    for (const bad of [undefined, 'kisa', temp, 12345678]) {
        const result = await complete(bad);
        assert.deepStrictEqual([result.status, result.mustChangePassword, result.token], [403, true, undefined], `yeni=${bad}`);
    }
    const done = await complete('yepyeni-sifre');
    assert.strictEqual(done.status, 200);
    assert.strictEqual((await call('GET', '/auth/me', { token: done.token })).status, 200);
    assert.strictEqual((await login('oyuncu', temp)).status, 400, 'geçici şifre bir kez kullanılır');
    assert.strictEqual((await login('oyuncu', 'yepyeni-sifre')).status, 200);
});

test('Yedek ve çip hareketleri yalnız admine açık; oyuncu kaydolunca başlangıç kaydı oluşur', async () => {
    const [admin, player] = [(await login('yonetici')).token, (await login('oyuncu')).token];
    for (const path of ['/admin/backup', '/admin/backup/last', '/admin/chip-log', '/admin/chip-log?userId=1']) {
        assert.strictEqual((await call('GET', path)).status, 401, path);
        assert.strictEqual((await call('GET', path, { token: player })).status, 403, path);
    }
    assert.strictEqual((await call('GET', '/admin/backup/last', { token: admin })).at, null);
    const backup = await call('GET', '/admin/backup', { token: admin });
    assert.strictEqual(backup.tables.User.length, 2);
    assert.strictEqual((await call('GET', '/admin/backup/last', { token: admin })).at, backup.createdAt);

    const { user } = await call('POST', '/auth/register', { body: { username: 'yeni', password: 'guzel-sifre' } });
    await call('POST', '/admin/update-chips', { token: admin, body: { userId: user.id, amount: 5 } });
    const { items } = await call('GET', `/admin/chip-log?userId=${user.id}`, { token: admin });
    assert.deepStrictEqual(items.map(i => [i.kind, i.amount, i.balance, i.note]), [['admin', 5, 3005, 'yonetici'], ['start', 0, 3000, '']]);
});

test('Normal girişte newPassword şifreyi değiştirmez', async () => {
    const result = await call('POST', '/auth/login', { body: { username: 'oyuncu', password: PASSWORD, newPassword: 'baska-sifre' } });
    assert.strictEqual(result.status, 200);
    assert.strictEqual((await login('oyuncu')).status, 200);
});

test('Veritabanı yanıt vermezse oturum geçersiz sayılmaz', async (t) => {
    const { token } = await login('oyuncu');
    t.mock.method(console, 'error', () => {});
    t.mock.method(User, 'findByPk', () => Promise.reject(new Error('koptu')));
    assert.strictEqual((await call('GET', '/auth/me', { token })).status, 503);
});

test('Deneme sınırı: birinin yanlış denemeleri başkasını kilitlemez, doğru girişler sayılmaz', async () => {
    for (let i = 0; i < 22; i++) assert.strictEqual((await login('oyuncu', PASSWORD, { from: '10.1.0.1' })).status, 200);
    for (let i = 0; i < 20; i++) assert.strictEqual((await login('oyuncu', 'yanlis', { from: '10.1.0.2' })).status, 400);
    assert.strictEqual((await login('oyuncu', PASSWORD, { from: '10.1.0.2' })).status, 429);
    assert.strictEqual((await login('oyuncu', PASSWORD, { from: '10.1.0.1' })).status, 200);
});
