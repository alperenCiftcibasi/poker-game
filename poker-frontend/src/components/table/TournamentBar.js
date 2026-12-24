import React, { useState, useEffect } from 'react';

const MEDALS = ['🥇', '🥈', '🥉'];
const medal = (place) => MEDALS[place - 1] || `${place}.`;

// Sonraki blind seviyesine kalan süre (dk:sn)
function LevelTimer({ endsAt }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const update = () => setLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [endsAt]);
  // Süre dolduysa artış, süren el bitince uygulanır
  return left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'sıradaki el';
}

// 🏆 Sit & Go bilgi şeridi: kayıt durumu / seviye, ödüller ve son turnuvanın sonucu.
// prizeIcon: ödülün çip türü; masadaki fişler para değildir (🪙).
function TournamentBar({ tournament, settings, maxPlayers, prizeIcon, notice }) {
  const { status, entryFee, startingStack, levelMs, entrants, remaining, prizePool, payouts, level, nextLevelAt, nextBlinds, last } = tournament;
  const running = status === 'running';

  return (
    <div className="pk-tour">
      <div className="pk-tour-row">
        <strong>🏆 Sit &amp; Go</strong>
        {running ? (
          <>
            <span>Seviye <b>{level}</b> · Blind <b>{settings.smallBlind}/{settings.bigBlind}</b></span>
            <span>Sonraki {nextBlinds[0]}/{nextBlinds[1]}: <b><LevelTimer endsAt={nextLevelAt} /></b></span>
            <span>Kalan <b>{remaining}/{entrants}</b></span>
          </>
        ) : (
          <>
            <span>{status === 'starting' ? 'Başlıyor…' : <>Kayıt açık · <b>{entrants}/{maxPlayers}</b></>}</span>
            <span>Giriş <b>{entryFee} {prizeIcon}</b></span>
            <span>{startingStack} 🪙 ile başlanır · {levelMs / 60000} dk'da bir blind artar</span>
          </>
        )}
        {entrants > 0 && (
          <span>
            Ödül <b>{prizePool} {prizeIcon}</b>
            {payouts.length > 1 && ` (${payouts.map((p, i) => `${medal(i + 1)} ${p}`).join('  ')})`}
          </span>
        )}
      </div>
      {notice && <div className="pk-tour-notice">{notice}</div>}
      {!running && last && (
        <div className="pk-tour-last">
          <strong>Son turnuva:</strong>
          {last.places.map(p => (
            <span key={p.id}>{medal(p.place)} {p.username}{p.prize > 0 && <b> +{p.prize} {prizeIcon}</b>}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default TournamentBar;
