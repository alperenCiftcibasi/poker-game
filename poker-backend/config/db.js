const { Sequelize, ConnectionError } = require('sequelize');
const path = require('path');

// Veritabanı seçimi:
//  - DATABASE_URL tanımlıysa (ör. Supabase Postgres) yönetilen Postgres kullanılır.
//    Render gibi efemer diskli host'larda veri kalıcılığı için gerekli.
//  - Tanımlı değilse yerel SQLite dosyasına düşülür (LAN/geliştirme, sıfır-config).
const DATABASE_URL = process.env.DATABASE_URL;
const DB_KIND = DATABASE_URL ? 'Postgres' : 'SQLite';

const sequelize = DATABASE_URL
    ? new Sequelize(DATABASE_URL, {
        dialect: 'postgres',
        logging: false,
        // Supabase (ve çoğu yönetilen Postgres) SSL ister.
        dialectOptions: { ssl: { require: true, rejectUnauthorized: false } }
    })
    : new Sequelize({
        dialect: 'sqlite',
        // SQLITE_PATH: gerçek veriye dokunmadan denemek için farklı bir dosya
        storage: process.env.SQLITE_PATH || path.join(__dirname, '../poker-database.sqlite'),
        logging: false // Terminali kalabalıklaştırmaması için logları kapattık
    });

// Kısa süreli bağlantı sorunu mu (yeniden denemeye değer), yoksa kalıcı bir hata mı?
const isConnectionError = (error) => error instanceof ConnectionError ||
    /^(ECONN|ETIMEDOUT|EPIPE|57P)/.test(error.original?.code || '') ||
    /Connection terminated/i.test(error.message);

let ready = false;
const isDbReady = () => ready;

// Şema koruması: production'da düz sync() var olan tabloya sütun EKLEMEZ, sonradan gelen
// sütunlar burada eklenir. Tekrar çalıştırılabilir ve iki veritabanında da çalışır. Hata
// yutulmaz: eksik sütunla açılan sunucu her sorguda hata verirdi.
const { TEXT, INTEGER, STRING, BOOLEAN } = Sequelize.DataTypes;
const ADDED_COLUMNS = {
    Users: {
        avatar: { type: TEXT, allowNull: true },
        tournamentChips: { type: INTEGER, allowNull: false, defaultValue: 0 },
        tokenVersion: { type: INTEGER, allowNull: false, defaultValue: 0 },
        mustChangePassword: { type: BOOLEAN, allowNull: false, defaultValue: false }
    },
    Tables: {
        type: { type: STRING, allowNull: false, defaultValue: 'normal' },
        format: { type: STRING, allowNull: false, defaultValue: 'cash' },
        startingStack: { type: INTEGER, allowNull: false, defaultValue: 0 },
        levelMinutes: { type: INTEGER, allowNull: false, defaultValue: 0 }
    }
};
const addMissingColumns = async () => {
    const qi = sequelize.getQueryInterface();
    for (const [tableName, columns] of Object.entries(ADDED_COLUMNS)) {
        const existing = await qi.describeTable(tableName);
        for (const [name, definition] of Object.entries(columns)) {
            if (existing[name]) continue;
            await qi.addColumn(tableName, name, definition);
            console.log(`🛠️  ${tableName}.${name} sütunu eklendi.`);
        }
    }
};

// Tabloları hazırlar. Yalnız bağlantı hatalarında false döner; diğer hatalar fırlatılır.
const prepareDB = async () => {
    try {
        await sequelize.authenticate();
    } catch (error) {
        // Bağlanamamanın nedeni ne olursa olsun (kapalı, duraklatılmış, yanlış adres) yeniden dene
        console.error(`❌ ${DB_KIND} Veritabanı Bağlantı Hatası:`, error.message);
        return false;
    }
    try {
        console.log(`✅ ${DB_KIND} Veritabanı Bağlantısı Başarılı!`);

        // B14: Şema mutasyonu (alter) yalnızca development'ta. Production'da alter
        // riskli olabileceğinden sadece eksik tabloları oluşturan düz sync kullanılır.
        if (process.env.NODE_ENV === 'production') {
            await sequelize.sync();
        } else {
            await sequelize.sync({ alter: true });
        }
        console.log('✅ Veritabanı tabloları hazır!');

        await addMissingColumns();

        // NOT: Eskiden burada her boot'ta `UPDATE Users SET isApproved = 1 ...`
        // çalışıyordu; bu admin onay sistemini deldiği için kaldırıldı (B14).
        return true;
    } catch (error) {
        if (!isConnectionError(error)) throw error;
        console.error(`❌ ${DB_KIND} Veritabanı bağlantısı hazırlık sırasında koptu:`, error.message);
        return false;
    }
};

// Veritabanı gelene kadar bekler; sunucu bu sırada ayakta kalıp "bakımda" yanıtı verir.
// Şema hatası gibi kalıcı sorunlarda fırlatır: süreç kapanır, Render önceki sürümü çalıştırır.
const connectDB = async (delays = [5000, 10000, 20000, 30000]) => {
    for (let attempt = 0; !(await prepareDB()); attempt++) {
        const delay = delays[Math.min(attempt, delays.length - 1)];
        console.log(`🔁 ${delay / 1000} sn sonra yeniden denenecek.`);
        await new Promise(resolve => setTimeout(resolve, delay));
    }
    ready = true;
};

// Veritabanı şu an yanıt veriyor mu? Herkese açık adresten çağrıldığı için sonuç 30 sn saklanır.
const PING_TTL = 30000;
const PING_TIMEOUT = 8000;
let lastPing = { at: -Infinity, result: null };
const pingDB = () => {
    if (!ready) return Promise.resolve(false);
    if (Date.now() - lastPing.at > PING_TTL) {
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('zaman aşımı')), PING_TIMEOUT);
        });
        const result = Promise.race([sequelize.query('SELECT COUNT(*) FROM "Users"'), timeout])
            .then(() => true, (error) => {
                console.error('❌ Veritabanı yanıt vermiyor:', error.message);
                return false;
            })
            .finally(() => clearTimeout(timer));
        lastPing = { at: Date.now(), result };
    }
    return lastPing.result;
};

module.exports = { sequelize, connectDB, isDbReady, pingDB };
