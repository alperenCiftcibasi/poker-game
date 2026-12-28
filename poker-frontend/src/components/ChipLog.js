import React, { useState, useEffect } from 'react';
import { SERVER_URL } from '../config';

const KINDS = {
  start: ['🏁', 'Kayıt başlangıcı'],
  play: ['🃏', 'Masalarda'],
  admin: ['🛠️', 'Admin işlemi'],
  refill: ['🌙', 'Gece yenilemesi'],
  treat: ['🎁', 'Ismarlama'],
  entry: ['🎟️', 'Sit & Go girişi'],
  prize: ['🏆', 'Sit & Go ödülü'],
  refund: ['↩️', 'Sit & Go iadesi']
};

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const when = (at) => (at
  ? new Date(at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'son kayıttan beri');

// 📜 Çip hareketleri listesi. path: /api/... (sorgu parametresi içerebilir), icon: tek para birimi varsa.
function ChipLog({ path, token, icon }) {
  const [items, setItems] = useState(null);
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const load = async (before) => {
    const url = `${SERVER_URL}${path}${before ? `${path.includes('?') ? '&' : '?'}before=${before}` : ''}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError('');
    load(null)
      .then(page => { if (!cancelled) { setItems(page.items); setNextBefore(page.nextBefore); } })
      .catch(() => { if (!cancelled) setError('Çip hareketleri yüklenemedi. Lütfen tekrar deneyin.'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, token]);

  const loadMore = async () => {
    setLoadingMore(true);
    setError('');
    try {
      const page = await load(nextBefore);
      setItems(prev => [...prev, ...page.items]);
      setNextBefore(page.nextBefore);
    } catch (e) {
      setError('Devamı yüklenemedi. Lütfen tekrar deneyin.');
    } finally {
      setLoadingMore(false);
    }
  };

  if (!items) return <p className="chiplog-empty">{error || 'Yükleniyor…'}</p>;
  if (items.length === 0) return <p className="chiplog-empty">Henüz çip hareketi yok.</p>;

  return (
    <div className="chiplog">
      {items.map(item => {
        const [emoji, label] = KINDS[item.kind] || ['•', item.kind];
        const coin = icon || (item.currency === 'tournamentChips' ? '💎' : '🍪');
        return (
          <div key={item.id} className="chiplog-row">
            <span aria-hidden="true">{emoji}</span>
            <span className="chiplog-info">
              {item.username && <strong>{item.username} · </strong>}
              {item.kind === 'play' ? (item.amount > 0 ? 'Masalarda kazanç' : 'Masalarda kayıp') : label}
              {item.note && ` · ${item.note}`}
              <small>{when(item.at)}</small>
            </span>
            <span className="chiplog-amount">
              {item.kind !== 'start' && <strong className={item.amount > 0 ? 'plus' : 'minus'}>{signed(item.amount)} {coin}</strong>}
              <small>Bakiye {item.balance}</small>
            </span>
          </div>
        );
      })}
      {error && <p className="chiplog-empty">{error}</p>}
      {nextBefore && (
        <button className="chiplog-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Yükleniyor…' : 'Daha eski hareketler'}
        </button>
      )}
    </div>
  );
}

const styles = `
  .chiplog { color: #ecf0f1; font-size: 14px; text-align: left; }
  .chiplog small { display: block; color: #a9b7c4; font-size: 12px; }
  .chiplog-row { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.08); }
  .chiplog-info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .chiplog-amount { flex: none; text-align: right; }
  .chiplog-amount .plus { color: #2ecc71; }
  .chiplog-amount .minus { color: #ff7b6b; }
  .chiplog-empty { text-align: center; color: #bdc3c7; padding: 24px 0; }
  .chiplog-more { width: 100%; margin-top: 12px; padding: 10px; border: none; border-radius: 6px; background: #34495e; color: #ecf0f1; font-weight: bold; cursor: pointer; }
`;

if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default ChipLog;
