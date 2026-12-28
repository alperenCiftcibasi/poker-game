// 💾 Admin panelinden indirilen yedeği BOŞ bir veritabanına geri yükler.
//
// Kullanım (poker-backend klasöründe, kimse oynamıyorken):
//   1) Supabase'de yeni bir proje açın; bağlantı adresini DATABASE_URL olarak verin.
//   2) node scripts/restore-backup.js "C:\yol\poker-yedek-2026-12-28.json"
//   3) Render'daki DATABASE_URL'i yeni adresle değiştirin.
//
// Hedefte tek bir kayıt bile varsa hiçbir şey yazmadan durur.

require('dotenv').config();
const fs = require('fs');

const file = process.argv[2];
if (!file || !process.env.DATABASE_URL) {
    console.error('Kullanım: DATABASE_URL tanımlıyken → node scripts/restore-backup.js <yedek dosyası>');
    process.exit(1);
}

const { sequelize } = require('../config/db');
const { restoreBackup } = require('../game/backup');

(async () => {
    const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
    await sequelize.sync(); // yalnız eksik tabloları oluşturur
    const counts = await restoreBackup(backup);
    console.log(`✅ ${backup.createdAt} tarihli yedek geri yüklendi:`);
    for (const [name, count] of Object.entries(counts)) console.log(`   ${name}: ${count}`);
})()
    .catch(error => { console.error('❌ Geri yüklenemedi:', error.message); process.exitCode = 1; })
    .finally(() => sequelize.close());
