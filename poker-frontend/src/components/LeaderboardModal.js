import React, { useState, useEffect } from 'react';
import Avatar from './Avatar';
import { SERVER_URL } from '../config';

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

// Hem normal (🏆 / chips / 🍪) hem turnuva (🏅 / tournamentChips / 💎) lider tablosunu render eder.
// title: modal başlığı, chipField: her oyuncuda okunacak alan, icon: çip ikonu.
function LeaderboardModal({
  show,
  onClose,
  leaderboardData,
  title = '🏆 Lider Tablosu',
  chipField = 'chips',
  icon = '🍪',
  token,
  type = 'normal', // haftalık tabloda sayılan çip türü
}) {
  const [tab, setTab] = useState('total'); // 'total' | 'week'
  const [weekly, setWeekly] = useState(null); // { players, lastWinner }
  const [error, setError] = useState('');

  useEffect(() => {
    if (!show || tab !== 'week') return;
    let cancelled = false;
    setWeekly(null);
    setError('');
    fetch(`${SERVER_URL}/api/stats/weekly?type=${type}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then(data => { if (!cancelled) setWeekly(data); })
      .catch(() => { if (!cancelled) setError('Haftalık tablo yüklenemedi. Lütfen tekrar deneyin.'); });
    return () => { cancelled = true; };
  }, [show, tab, type, token]);

  if (!show) return null;

  const isWeek = tab === 'week';
  const rows = isWeek ? weekly?.players : leaderboardData;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content leaderboard-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button className="modal-close-btn" onClick={onClose}>✕</button>
        </div>

        <div className="leaderboard-tabs">
          <button className={isWeek ? '' : 'active'} onClick={() => setTab('total')}>Toplam çip</button>
          <button className={isWeek ? 'active' : ''} onClick={() => setTab('week')}>Bu hafta</button>
        </div>

        <div className="leaderboard-list">
          {isWeek && (
            <p className="leaderboard-note">
              Pazartesiden beri masalarda kazanılan ve kaybedilen çip. Sit &amp; Go dahil değil.
              {weekly?.lastWinner && (
                <><br />👑 Geçen haftanın birincisi: <strong>{weekly.lastWinner.username}</strong> ({signed(weekly.lastWinner.net)} {icon})</>
              )}
            </p>
          )}
          {isWeek && error ? (
            <p className="no-data">{error}</p>
          ) : !rows ? (
            <p className="no-data">Veri yükleniyor...</p>
          ) : rows.length === 0 ? (
            <p className="no-data">{isWeek ? 'Bu hafta henüz el oynanmadı.' : 'Henüz oyuncu bulunmuyor.'}</p>
          ) : (
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>Sıra</th>
                  <th>Oyuncu</th>
                  <th>{isWeek ? 'Kâr / zarar' : 'Chip'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((player, index) => (
                  <tr key={player.id} className={index < 3 ? `rank-${index + 1}` : ''}>
                    <td className="rank-cell">
                      {index === 0 && '🥇'}
                      {index === 1 && '🥈'}
                      {index === 2 && '🥉'}
                      {index > 2 && `${index + 1}.`}
                    </td>
                    <td className="player-cell">
                      <span className="player-cell-inner">
                        <Avatar userId={player.id} username={player.username} size={32} />
                        {player.username}
                      </span>
                    </td>
                    <td className="chips-cell">
                      {isWeek ? signed(player.net) : player[chipField]} {icon}
                      {isWeek && <small>{player.hands} el</small>}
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
  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.75);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    animation: fadeIn 0.2s ease-in;
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .modal-content {
    background: #2c3e50;
    border-radius: 12px;
    padding: 0;
    max-width: 600px;
    width: 90%;
    max-height: 80vh;
    overflow: hidden;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
    animation: slideUp 0.3s ease-out;
  }

  @keyframes slideUp {
    from { transform: translateY(30px); opacity: 0; }
    to { transform: translateY(0); opacity: 1; }
  }

  .modal-header {
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    padding: 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid #34495e;
  }

  .modal-header h2 {
    margin: 0;
    color: white;
    font-size: 24px;
  }

  .modal-close-btn {
    background: rgba(255, 255, 255, 0.2);
    border: none;
    color: white;
    font-size: 24px;
    width: 35px;
    height: 35px;
    border-radius: 50%;
    cursor: pointer;
    transition: 0.2s;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal-close-btn:hover {
    background: rgba(255, 255, 255, 0.3);
    transform: rotate(90deg);
  }

  .leaderboard-tabs { display: flex; gap: 8px; padding: 12px 20px 0; }
  .leaderboard-tabs button { flex: 1; padding: 9px 12px; border-radius: 6px; border: 1px solid #46627f; background: #34495e; color: #ecf0f1; font-size: 14px; font-weight: bold; cursor: pointer; }
  .leaderboard-tabs button.active { background: #2980b9; border-color: #2980b9; }
  .leaderboard-note { margin: 0 0 8px; color: #bdc3c7; font-size: 14px; line-height: 1.6; text-align: left; }
  .leaderboard-table .chips-cell small { display: block; font-size: 12px; font-weight: normal; color: #ecf0f1; }

  .leaderboard-list {
    padding: 14px 20px 20px;
    max-height: calc(80vh - 135px);
    overflow-y: auto;
  }

  .leaderboard-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0 8px;
  }

  .leaderboard-table thead th {
    color: #bdc3c7;
    text-align: left;
    padding: 10px 15px;
    font-weight: 600;
    font-size: 14px;
    text-transform: uppercase;
    position: sticky;
    top: 0;
    background: #2c3e50;
  }

  .leaderboard-table tbody tr {
    background: #34495e;
    transition: 0.2s;
  }

  .leaderboard-table tbody tr:hover {
    background: #3d566e;
    transform: scale(1.02);
  }

  .leaderboard-table tbody tr.rank-1 {
    background: linear-gradient(90deg, #f39c12 0%, #f1c40f 100%);
  }

  .leaderboard-table tbody tr.rank-2 {
    background: linear-gradient(90deg, #95a5a6 0%, #bdc3c7 100%);
  }

  .leaderboard-table tbody tr.rank-3 {
    background: linear-gradient(90deg, #d35400 0%, #e67e22 100%);
  }

  .leaderboard-table tbody tr.rank-1,
  .leaderboard-table tbody tr.rank-2,
  .leaderboard-table tbody tr.rank-3 {
    font-weight: bold;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.3);
  }

  .leaderboard-table td {
    padding: 15px;
    color: white;
    font-size: 16px;
  }

  .rank-cell {
    font-size: 20px;
    text-align: center;
    width: 60px;
  }

  .player-cell {
    font-weight: 500;
  }

  .player-cell-inner {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .chips-cell {
    text-align: right;
    font-weight: bold;
    color: #f1c40f;
  }

  .no-data {
    text-align: center;
    color: #95a5a6;
    padding: 40px;
    font-size: 16px;
  }

  /* Scrollbar Styling */
  .leaderboard-list::-webkit-scrollbar {
    width: 8px;
  }

  .leaderboard-list::-webkit-scrollbar-track {
    background: #2c3e50;
    border-radius: 10px;
  }

  .leaderboard-list::-webkit-scrollbar-thumb {
    background: #667eea;
    border-radius: 10px;
  }

  .leaderboard-list::-webkit-scrollbar-thumb:hover {
    background: #764ba2;
  }
`;

// Inject styles
if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default LeaderboardModal;
