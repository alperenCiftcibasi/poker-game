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

        // Şema koruması: `avatar` sütunu eski kurulumlarda olmayabilir. Production'da
        // plain sync() var olan tabloya sütun EKLEMEZ; dev'de alter:true ekler ama bu
        // guard her iki ortamda da idempotenttir. Diyalektten bağımsız çalışır.
        try {
            const qi = sequelize.getQueryInterface();
            const table = await qi.describeTable('Users');
            if (!table.avatar) {
                await qi.addColumn('Users', 'avatar', {
                    type: Sequelize.DataTypes.TEXT,
                    allowNull: true
                });
                console.log('🛠️  Users.avatar sütunu eklendi.');
            }
        } catch (e) {
            if (isConnectionError(e)) throw e; // sütun eksik kalmasın, baştan dene
            console.warn('⚠️  avatar sütunu kontrolü atlandı:', e.message);
        }

        // Turnuva çipi para birimi için şema koruması. Avatar guard'ıyla aynı mantık:
        // production'da plain sync() var olan tabloya sütun eklemez; bu guard idempotenttir.
        try {
            const qi = sequelize.getQueryInterface();
            const usersTable = await qi.describeTable('Users');
            if (!usersTable.tournamentChips) {
                await qi.addColumn('Users', 'tournamentChips', {
                    type: Sequelize.DataTypes.INTEGER,
                    allowNull: false,
                    defaultValue: 0
                });
                console.log('🛠️  Users.tournamentChips sütunu eklendi.');
            }
            const tablesTable = await qi.describeTable('Tables');
            if (!tablesTable.type) {
                await qi.addColumn('Tables', 'type', {
                    type: Sequelize.DataTypes.STRING,
                    allowNull: false,
                    defaultValue: 'normal'
                });
                console.log('🛠️  Tables.type sütunu eklendi.');
            }
            const sitgoColumns = {
                format: { type: Sequelize.DataTypes.STRING, defaultValue: 'cash' },
                startingStack: { type: Sequelize.DataTypes.INTEGER, defaultValue: 0 },
                levelMinutes: { type: Sequelize.DataTypes.INTEGER, defaultValue: 0 }
            };
            for (const [name, column] of Object.entries(sitgoColumns)) {
                if (tablesTable[name]) continue;
                await qi.addColumn('Tables', name, { ...column, allowNull: false });
                console.log(`🛠️  Tables.${name} sütunu eklendi.`);
            }
        } catch (e) {
            if (isConnectionError(e)) throw e; // sütun eksik kalmasın, baştan dene
            console.warn('⚠️  turnuva çipi sütun kontrolü atlandı:', e.message);
        }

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
