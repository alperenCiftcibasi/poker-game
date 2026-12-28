import React, { useState, useEffect, useCallback } from 'react';
import { SERVER_URL } from '../config';
import { showToast } from '../utils/toast';
import ChipLog from './ChipLog';

const BACKUP_REMINDER_DAYS = 7;

function AdminPanel({ show, onClose, token }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [chipLog, setChipLog] = useState(null); // 📜 açık hareket listesi: { userId?, username? }
  const [chipLogType, setChipLogType] = useState('normal');
  const [lastBackup, setLastBackup] = useState(undefined); // ISO tarih | null = hiç alınmadı | undefined = bilinmiyor
  const [backingUp, setBackingUp] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/users`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (!res.ok) {
        const errorData = await res.json();
        showToast(errorData.message || 'Kullanıcılar yüklenemedi', 'error');
        return;
      }
      
      const data = await res.json();
      setUsers(data);
    } catch (error) {
      console.error('Kullanıcı yükleme hatası:', error);
      showToast('Kullanıcılar yüklenirken bir hata oluştu.', 'error');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (show) {
      loadUsers();
      setChipLog(null);
      fetch(`${SERVER_URL}/api/admin/backup/last`, { headers: { Authorization: `Bearer ${token}` } })
        .then(res => (res.ok ? res.json() : {}))
        .then(data => setLastBackup(data.at))
        .catch(() => {}); // yalnız hatırlatma satırı görünmez
    }
  }, [show, loadUsers, token]);

  // 💾 Bütün veritabanını JSON dosyası olarak indir
  const handleBackup = async () => {
    setBackingUp(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/backup`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `poker-yedek-${new Date().toLocaleDateString('en-CA')}.json`; // 2026-12-28
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setLastBackup(new Date().toISOString());
      showToast('Yedek indirildi. Dosyayı kimseyle paylaşmayın.', 'success');
    } catch (error) {
      console.error('Yedek hatası:', error);
      showToast('Yedek indirilemedi. Lütfen tekrar deneyin.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleUpdateChips = async (userId, username) => {
    const amount = prompt(`${username} için çip miktarı girin:\n(Eklemek için pozitif, çıkarmak için negatif sayı)`);
    
    if (amount === null) return; // İptal
    
    const chipAmount = parseInt(amount);
    if (isNaN(chipAmount)) {
      showToast('Geçerli bir sayı girin!', 'error');
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/update-chips`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId, amount: chipAmount })
      });

      const data = await res.json();
      
      if (!res.ok) {
        showToast(data.message || 'İşlem başarısız', 'error');
        return;
      }

      showToast(data.message, 'success');
      loadUsers(); // Listeyi yenile
    } catch (error) {
      console.error('Chip güncelleme hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  const handleUpdateTournamentChips = async (userId, username) => {
    const amount = prompt(`${username} için turnuva çipi miktarı girin:\n(Eklemek için pozitif, çıkarmak için negatif sayı)`);

    if (amount === null) return; // İptal

    const chipAmount = parseInt(amount);
    if (isNaN(chipAmount)) {
      showToast('Geçerli bir sayı girin!', 'error');
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/update-tournament-chips`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId, amount: chipAmount })
      });

      const data = await res.json();

      if (!res.ok) {
        showToast(data.message || 'İşlem başarısız', 'error');
        return;
      }

      showToast(data.message, 'success');
      loadUsers(); // Listeyi yenile
    } catch (error) {
      console.error('Turnuva çipi güncelleme hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  const handleToggleAdmin = async (userId, username, currentStatus) => {
    const action = currentStatus ? 'kaldırmak' : 'vermek';
    if (!window.confirm(`${username} kullanıcısına admin yetkisi ${action} istediğinize emin misiniz?`)) {
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/toggle-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId })
      });

      const data = await res.json();
      
      if (!res.ok) {
        showToast(data.message || 'İşlem başarısız', 'error');
        return;
      }

      showToast(data.message, 'success');
      loadUsers(); // Listeyi yenile
    } catch (error) {
      console.error('Admin yetkisi değiştirme hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  const handleResetPassword = async (userId, username) => {
    if (!window.confirm(`${username} kullanıcısının şifresi sıfırlansın mı?\n\nEski şifresi geçersiz olur ve açık oturumları kapanır. Oyundaysa bağlantısı kopar.`)) {
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId })
      });

      const data = await res.json();

      if (!res.ok) {
        showToast(data.message || 'İşlem başarısız', 'error');
        return;
      }

      // prompt: şifre seçilip kopyalanabilsin
      window.prompt(`${data.message}\nKopyalayıp oyuncuya iletin, bir daha gösterilmez. Oyuncu girerken yeni şifresini belirleyecek.`, data.temporaryPassword);
      loadUsers();
    } catch (error) {
      console.error('Şifre sıfırlama hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  const handleDeleteUser = async (userId, username) => {
    if (!window.confirm(`${username} kullanıcısını silmek istediğinize emin misiniz?\nBu işlem geri alınamaz!`)) {
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/user/${userId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      const data = await res.json();
      
      if (!res.ok) {
        showToast(data.message || 'Silme işlemi başarısız', 'error');
        return;
      }

      showToast(data.message, 'success');
      loadUsers(); // Listeyi yenile
    } catch (error) {
      console.error('Kullanıcı silme hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  const handleApproveUser = async (userId, username, approve) => {
    const action = approve ? 'onaylamak' : 'reddetmek';
    if (!window.confirm(`${username} kullanıcısını ${action} istediğinize emin misiniz?`)) {
      return;
    }

    try {
      const res = await fetch(`${SERVER_URL}/api/admin/approve-user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId, approve })
      });

      const data = await res.json();
      
      if (!res.ok) {
        showToast(data.message || 'İşlem başarısız', 'error');
        return;
      }

      showToast(data.message, 'success');
      loadUsers(); // Listeyi yenile
    } catch (error) {
      console.error('Kullanıcı onaylama hatası:', error);
      showToast('İşlem sırasında bir hata oluştu.', 'error');
    }
  };

  if (!show) return null;

  const backupAge = lastBackup ? (Date.now() - new Date(lastBackup)) / 86400000 : Infinity;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content admin-panel-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header admin-header">
          <h2>⚙️ Admin Paneli</h2>
          <button className="modal-close-btn" onClick={onClose}>✕</button>
        </div>
        
        <div className="admin-panel-content">
          <div className="admin-tools">
            {chipLog ? (
              <button onClick={() => setChipLog(null)}>← Oyuncular</button>
            ) : (
              <button onClick={() => setChipLog({})}>📜 Çip hareketleri</button>
            )}
            <button onClick={handleBackup} disabled={backingUp}>{backingUp ? 'Hazırlanıyor…' : '💾 Yedek indir'}</button>
            {lastBackup !== undefined && (
              <span className={backupAge > BACKUP_REMINDER_DAYS ? 'late' : ''}>
                {lastBackup
                  ? `Son yedek: ${new Date(lastBackup).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}`
                  : 'Henüz yedek alınmadı'}
                {backupAge > BACKUP_REMINDER_DAYS && ' · yeni yedek alın'}
              </span>
            )}
          </div>
          {chipLog ? (
            <>
              <div className="admin-log-head">
                <strong>{chipLog.username ? `${chipLog.username} · çip hareketleri` : 'Tüm oyuncuların son hareketleri'}</strong>
                {chipLog.userId && (
                  <select value={chipLogType} onChange={(e) => setChipLogType(e.target.value)} aria-label="Çip türü">
                    <option value="normal">🍪 Normal</option>
                    <option value="tournament">💎 Turnuva çipi</option>
                  </select>
                )}
              </div>
              <ChipLog
                token={token}
                path={chipLog.userId ? `/api/admin/chip-log?userId=${chipLog.userId}&type=${chipLogType}` : '/api/admin/chip-log'}
                icon={chipLog.userId ? (chipLogType === 'tournament' ? '💎' : '🍪') : undefined}
              />
            </>
          ) : loading ? (
            <p className="loading-text">Yükleniyor...</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Kullanıcı Adı</th>
                  <th>Çip</th>
                  <th>Turnuva Çipi</th>
                  <th>Rol</th>
                  <th>Durum</th>
                  <th>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.id}</td>
                    <td className="username-cell">{user.username}</td>
                    <td className="chips-cell">{user.chips} 🍪</td>
                    <td className="tournament-chips-cell">{user.tournamentChips ?? 0} 💎</td>
                    <td className="role-cell">
                      {user.isAdmin ? <span className="admin-badge">Admin</span> : <span className="user-badge">Oyuncu</span>}
                    </td>
                    <td className="status-cell">
                      {user.isApproved ? (
                        <span className="approved-badge">{user.mustChangePassword ? '🔑 Geçici şifre' : '✅ Onaylı'}</span>
                      ) : (
                        <span className="pending-badge">⏳ Bekliyor</span>
                      )}
                    </td>
                    <td className="actions-cell">
                      {!user.isApproved && (
                        <>
                          <button 
                            className="btn-admin btn-approve" 
                            onClick={() => handleApproveUser(user.id, user.username, true)}
                            title="Hesabı Onayla"
                          >
                            ✅
                          </button>
                          <button 
                            className="btn-admin btn-reject" 
                            onClick={() => handleApproveUser(user.id, user.username, false)}
                            title="Hesabı Reddet"
                          >
                            ❌
                          </button>
                        </>
                      )}
                      <button
                        className="btn-admin btn-chips"
                        onClick={() => handleUpdateChips(user.id, user.username)}
                        title="Çip Ekle/Çıkar"
                      >
                        💰
                      </button>
                      <button
                        className="btn-admin btn-tournament-chips"
                        onClick={() => handleUpdateTournamentChips(user.id, user.username)}
                        title="Turnuva Çipi Ekle/Çıkar"
                      >
                        💎
                      </button>
                      <button 
                        className="btn-admin btn-toggle-admin" 
                        onClick={() => handleToggleAdmin(user.id, user.username, user.isAdmin)}
                        title="Admin Yap/Kaldır"
                      >
                        🎖️
                      </button>
                      <button
                        className="btn-admin btn-chip-log"
                        onClick={() => setChipLog({ userId: user.id, username: user.username })}
                        title="Çip Hareketleri"
                      >
                        📜
                      </button>
                      <button
                        className="btn-admin btn-reset-password"
                        onClick={() => handleResetPassword(user.id, user.username)}
                        title="Şifreyi Sıfırla"
                      >
                        🔑
                      </button>
                      <button 
                        className="btn-admin btn-delete" 
                        onClick={() => handleDeleteUser(user.id, user.username)}
                        title="Kullanıcıyı Sil"
                      >
                        🗑️
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = `
  .admin-panel-modal {
    max-width: 900px;
    width: 95%;
    max-height: 85vh;
  }

  .admin-header {
    background: linear-gradient(135deg, #e74c3c 0%, #c0392b 100%);
  }

  .admin-panel-content {
    padding: 20px;
    max-height: calc(85vh - 80px);
    overflow-y: auto;
  }

  .admin-tools, .admin-log-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 14px; color: #ecf0f1; }
  .admin-tools button { padding: 9px 14px; border: none; border-radius: 6px; background: #2980b9; color: #fff; font-size: 14px; font-weight: bold; cursor: pointer; }
  .admin-tools button:disabled { opacity: 0.6; cursor: wait; }
  .admin-tools span { font-size: 13px; color: #bdc3c7; }
  .admin-tools span.late { color: #f5b041; font-weight: bold; }
  .admin-log-head select { margin-left: auto; padding: 7px 10px; border-radius: 6px; border: 1px solid #46627f; background: #34495e; color: #ecf0f1; }

  .loading-text {
    text-align: center;
    color: #95a5a6;
    padding: 40px;
    font-size: 16px;
  }

  .admin-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0 10px;
  }

  .admin-table thead th {
    color: #ecf0f1;
    text-align: left;
    padding: 12px;
    font-weight: 600;
    font-size: 13px;
    text-transform: uppercase;
    background: #34495e;
    position: sticky;
    top: 0;
    z-index: 10;
  }

  .admin-table tbody tr {
    background: #34495e;
    transition: 0.2s;
  }

  .admin-table tbody tr:hover {
    background: #3d566e;
    transform: scale(1.01);
  }

  .admin-table td {
    padding: 12px;
    color: white;
    font-size: 14px;
    vertical-align: middle;
  }

  .username-cell {
    font-weight: 500;
    color: #3498db;
  }

  .chips-cell {
    font-weight: bold;
    color: #f1c40f;
  }

  .tournament-chips-cell {
    font-weight: bold;
    color: #bb8fce;
  }

  .role-cell {
    text-align: center;
  }

  .admin-badge, .user-badge {
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: bold;
    display: inline-block;
  }

  .admin-badge {
    background: linear-gradient(135deg, #e74c3c 0%, #c0392b 100%);
    color: white;
  }

  .user-badge {
    background: #7f8c8d;
    color: white;
  }

  .status-cell {
    text-align: center;
  }

  .approved-badge, .pending-badge {
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: bold;
    display: inline-block;
  }

  .approved-badge {
    background: #27ae60;
    color: white;
  }

  .pending-badge {
    background: #f39c12;
    color: white;
    animation: pulse 2s infinite;
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  .actions-cell {
    text-align: right;
    white-space: nowrap;
  }

  .btn-admin {
    background: #2c3e50;
    border: 1px solid #34495e;
    color: white;
    padding: 8px 12px;
    margin: 0 3px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 16px;
    transition: 0.2s;
  }

  .btn-admin:hover {
    transform: scale(1.1);
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
  }

  .btn-chips:hover {
    background: #27ae60;
  }

  .btn-tournament-chips:hover {
    background: #8e44ad;
  }

  .btn-toggle-admin:hover {
    background: #3498db;
  }

  .btn-delete:hover {
    background: #e74c3c;
  }

  .btn-approve:hover {
    background: #27ae60;
  }

  .btn-reject:hover {
    background: #e67e22;
  }

  /* Scrollbar Styling */
  .admin-panel-content::-webkit-scrollbar {
    width: 8px;
  }

  .admin-panel-content::-webkit-scrollbar-track {
    background: #2c3e50;
    border-radius: 10px;
  }

  .admin-panel-content::-webkit-scrollbar-thumb {
    background: #e74c3c;
    border-radius: 10px;
  }

  .admin-panel-content::-webkit-scrollbar-thumb:hover {
    background: #c0392b;
  }
`;

// Inject styles
if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default AdminPanel;
