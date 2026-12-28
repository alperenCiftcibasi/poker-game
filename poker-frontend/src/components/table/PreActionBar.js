import React from 'react';

// ⏩ Sıra bende değilken: hamleyi önceden işaretle. Aynı düğmeye tekrar basınca iptal olur.
function PreActionBar({ selected, onSelect, callAmount, myChips }) {
  const options = [
    { type: 'checkFold', label: callAmount > 0 ? 'Fold' : 'Check / Fold' },
    callAmount > 0
      ? { type: 'call', label: callAmount >= myChips ? `Call ${myChips} · ALL-IN` : `Call ${callAmount}` }
      : { type: 'check', label: 'Check' }
  ];
  return (
    <div className="pk-preactions">
      <span className="pk-preactions-title">⏩ Sıra gelince:</span>
      {options.map(({ type, label }) => (
        <button
          key={type}
          className={`pk-preaction ${selected === type ? 'sel' : ''}`}
          aria-pressed={selected === type}
          onClick={() => onSelect(selected === type ? null : type)}
        >
          {selected === type ? '☑' : '☐'} {label}
        </button>
      ))}
    </div>
  );
}

export default PreActionBar;
