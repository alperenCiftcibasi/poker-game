import React, { useState, useEffect } from 'react';

// Aksiyon çubuğu: FOLD / CHECK-CALL / RAISE (slider + ön ayarlar) + dairesel süre göstergesi.
// Tüm raise değerleri "raise to" (bu sokaktaki toplam hedef bahis) cinsindendir.
function ActionBar({
  onAction, callAmount, betToMatch, myChips, minRaiseTo, maxRaiseTo,
  raiseStep, pot, timeLeft, turnDuration, timeBank = 0, onUseTimeBank
}) {
  const canRaise = maxRaiseTo > betToMatch;
  const safeMinRaise = Math.min(minRaiseTo, maxRaiseTo);
  const [raiseTo, setRaiseTo] = useState(safeMinRaise);

  // Miktar kutusuna yazılan ham metin; yazarken kırpılmasın diye raiseTo'dan ayrı (null = yazılmıyor)
  const [draft, setDraft] = useState(null);

  // Sıra bize gelince / min raise değişince slider'ı sıfırla
  useEffect(() => { setRaiseTo(safeMinRaise); }, [safeMinRaise]);

  const clamp = (v) => Math.max(safeMinRaise, Math.min(maxRaiseTo, Math.round(v)));

  // Ön ayarlar pota göre: önce call edilir, sonra potun oranı kadar artırılır
  const potRaise = (fraction) => clamp(betToMatch + (pot + callAmount) * fraction);
  const presets = [
    { key: 'min', label: 'Min', to: safeMinRaise },
    { key: 'half', label: '½ Pot', to: potRaise(0.5) },
    { key: 'threeQuarter', label: '¾ Pot', to: potRaise(0.75) },
    { key: 'pot', label: 'Pot', to: potRaise(1) },
    { key: 'max', label: 'All-in', to: maxRaiseTo }
  ];
  // Kısa yığında birkaç ön ayar aynı tutara denk gelebilir; yalnız biri işaretli görünsün
  const selectedPreset = presets.find(p => p.to === raiseTo)?.key;

  const handleType = (e) => {
    const text = e.target.value.replace(/\D/g, '');
    setDraft(text);
    setRaiseTo(clamp(Number(text)));
  };

  const isAllIn = raiseTo >= maxRaiseTo;
  const callIsAllIn = callAmount >= myChips && callAmount > 0;

  // Dairesel süre göstergesi
  const frac = turnDuration > 0 ? Math.max(0, Math.min(1, timeLeft / turnDuration)) : 0;
  const danger = timeLeft <= 5;

  return (
    <div className="pk-actionbar">
      <div className="pk-timer">
        <div className={`pk-timer-ring ${danger ? 'danger' : ''}`} style={{ '--turn-deg': `${frac * 360}deg` }}>
          <span className="pk-timer-num">{timeLeft}</span>
        </div>
        {timeBank > 0 && (
          <button className="pk-timebank" onClick={onUseTimeBank} title={`Ek süre: ${timeBank} hakkınız kaldı`}>
            +15 sn ({timeBank})
          </button>
        )}
      </div>

      <div className="pk-actionbar-main">
        <div className="pk-action-primary">
          <button className="pk-btn fold" onClick={() => onAction('fold')}>FOLD</button>
          <button className="pk-btn call" onClick={() => onAction(callAmount > 0 ? 'call' : 'check')}>
            {callAmount > 0
              ? (callIsAllIn ? `CALL ${myChips} · ALL-IN` : `CALL ${callAmount}`)
              : 'CHECK'}
          </button>
          {canRaise && (
            <button className="pk-btn raise" onClick={() => onAction('raise', raiseTo)}>
              {isAllIn ? `ALL-IN ${raiseTo} 🔥` : `RAISE ${raiseTo}`}
            </button>
          )}
        </div>

        {canRaise && (
          <div className="pk-raise-controls">
            <div className="pk-presets">
              {presets.map((p) => (
                <button
                  key={p.key}
                  className={`pk-preset ${selectedPreset === p.key ? 'sel' : ''}`}
                  onClick={() => setRaiseTo(p.to)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="pk-slider-row">
              <button className="pk-step" onClick={() => setRaiseTo((v) => clamp(v - raiseStep))}>−</button>
              <input
                type="range"
                className="pk-slider"
                min={safeMinRaise}
                max={maxRaiseTo}
                step={raiseStep}
                value={raiseTo}
                onChange={(e) => setRaiseTo(clamp(Number(e.target.value)))}
              />
              <input
                type="text"
                inputMode="numeric"
                className="pk-raise-input"
                aria-label="Artırma miktarı"
                value={draft ?? raiseTo}
                onChange={handleType}
                onFocus={(e) => e.target.select()}
                onBlur={() => setDraft(null)}
                onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
              />
              <button className="pk-step" onClick={() => setRaiseTo((v) => clamp(v + raiseStep))}>+</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ActionBar;
