// 💾 Veritabanı yedeği: bütün tablolar tek JSON dosyasında. Geri yükleme: scripts/restore-backup.js

const { sequelize } = require('../config/db');
const SystemState = require('../models/SystemState');

const LAST_BACKUP_KEY = 'lastBackupAt';
const FORMAT = 1;

// Geri yükleme de bu sırayla yazar. Yeni model eklenince buraya da eklenmeli (test denetler).
const MODELS = [
    require('../models/User'), require('../models/Table'), require('../models/Tournament'),
    require('../models/TournamentEntry'), require('../models/Hand'), require('../models/HandPlayer'),
    require('../models/PlayerStat'), require('../models/Badge'), require('../models/ChipLog'), SystemState
];

async function createBackup() {
    // Postgres'te tek bir andaki görüntü okunur: yedek sürerken değişen bakiye yarım yansımaz
    const options = sequelize.getDialect() === 'postgres' ? { isolationLevel: 'REPEATABLE READ' } : {};
    const tables = await sequelize.transaction(options, async (transaction) => {
        const result = {};
        for (const model of MODELS) result[model.name] = await model.findAll({ raw: true, transaction });
        return result;
    });
    const createdAt = new Date().toISOString();
    await SystemState.upsert({ key: LAST_BACKUP_KEY, value: createdAt });
    return { format: FORMAT, createdAt, tables };
}

async function lastBackupAt() {
    return (await SystemState.findByPk(LAST_BACKUP_KEY))?.value || null;
}

// Yalnız BOŞ veritabanına yazar: var olan hesapların üzerine asla yazmaz.
async function restoreBackup(backup) {
    if (backup?.format !== FORMAT || !Array.isArray(backup.tables?.User)) throw new Error('Bu dosya bir poker yedeği değil.');
    for (const model of MODELS) {
        if (await model.count() > 0) throw new Error(`Hedef veritabanı boş değil (${model.name} tablosunda kayıt var). Hiçbir şey yazılmadı.`);
    }
    const counts = {};
    await sequelize.transaction(async (transaction) => {
        for (const model of MODELS) {
            const rows = backup.tables[model.name] || [];
            for (let i = 0; i < rows.length; i += 500) {
                await model.bulkCreate(rows.slice(i, i + 500), { transaction, silent: true });
            }
            counts[model.name] = rows.length;
            // Elle id yazıldı: Postgres'in sayacı en büyük id'den devam etsin
            if (sequelize.getDialect() === 'postgres' && rows.length > 0 && model.rawAttributes.id) {
                const table = `"${model.getTableName()}"`;
                await sequelize.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT MAX(id) FROM ${table}))`, { transaction });
            }
        }
    });
    return counts;
}

module.exports = { createBackup, restoreBackup, lastBackupAt, MODELS };
