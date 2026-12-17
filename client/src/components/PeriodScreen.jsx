import { useState } from 'react';
import AppBar from './AppBar.jsx';
import { ddmmyyyy, parseDdmmyyyy } from '../lib/format.js';

const RANGE_MODES = [
  ['ytd', 'YTD', 'Current Financial Year'],
  ['twoYearYtd', '1Y + YTD', 'Current Financial Year + Last Financial Year'],
  ['inception', 'Inception to date', 'Everything in the file, from when the company started'],
  ['custom', 'Custom Date Range', 'Choose your own start and end dates'],
];

/**
 * Full-screen period picker — reachable right after connecting, and again
 * via "Change period" from the results screen. The company name comes from
 * `status.companyName` (a lightweight companyinfo call the /status endpoint
 * makes) until a full summary exists, then prefers the summary's own copy.
 */
export default function PeriodScreen({ summary, status, range, onApply, onBack, busy }) {
  const [mode, setMode] = useState(range.mode ?? 'twoYearYtd');
  // Typed as dd/mm/yyyy (a native date picker follows the browser's locale
  // and can show mm/dd/yyyy), converted to ISO only when applied.
  const [start, setStart] = useState(range.start ? ddmmyyyy(range.start) : '');
  const [end, setEnd] = useState(range.end ? ddmmyyyy(range.end) : '');

  const startIso = parseDdmmyyyy(start);
  const endIso = parseDdmmyyyy(end);
  const startBad = start !== '' && !startIso;
  const endBad = end !== '' && !endIso;
  const orderBad = Boolean(startIso && endIso && startIso > endIso);
  const customInvalid = !startIso || !endIso || orderBad;

  const apply = () => {
    if (mode === 'custom') {
      if (customInvalid) return;
      onApply({ mode: 'custom', start: startIso, end: endIso });
    } else {
      onApply({ mode });
    }
  };

  return (
    <section className="screen">
      <div className="wrap">
        <AppBar />
        <div className="bar">
          <div className="who">
            {summary?.company?.name ?? status?.companyName ?? 'Connected company'}
            <span>
              Realm {summary?.realmId ?? status?.realmId} · {status?.environment}
              {summary?.company?.fiscalYearStartMonth && ` · fiscal year starts ${summary.company.fiscalYearStartMonth}`}
            </span>
          </div>
          <button className="ghost" type="button" onClick={onBack}>Use a different company</button>
        </div>

        <div className="eyebrow">Choose a period</div>
        <h2 style={{ fontFamily: 'var(--display)', fontWeight: 500, fontSize: 27, margin: '12px 0 0' }}>
          Which period should I count?
        </h2>
        <p className="lede" style={{ fontSize: '15.5px' }}>
          Transaction counts and "created in range" list figures cover records dated inside the
          range. Financial reports use the same span.
        </p>

        <div className="picks">
          {RANGE_MODES.map(([m, label, desc]) => (
            <button
              key={m}
              type="button"
              className={`pick ${mode === m ? 'on' : ''}`}
              onClick={() => setMode(m)}
            >
              <h3>{label}</h3>
              <p>{desc}</p>
            </button>
          ))}
        </div>

        {mode === 'custom' && (
          <div className="custom">
            <div className="field">
              <label htmlFor="range-start">From</label>
              <input
                id="range-start"
                type="text"
                inputMode="numeric"
                placeholder="dd/mm/yyyy"
                autoComplete="off"
                value={start}
                aria-invalid={startBad}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="range-end">To</label>
              <input
                id="range-end"
                type="text"
                inputMode="numeric"
                placeholder="dd/mm/yyyy"
                autoComplete="off"
                value={end}
                aria-invalid={endBad}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
            {(startBad || endBad || orderBad) && (
              <p className="field-error" role="alert" style={{ color: '#b3261e', fontSize: 13, margin: '8px 0 0', flexBasis: '100%' }}>
                {startBad || endBad
                  ? 'Enter dates as dd/mm/yyyy, for example 30/11/2026.'
                  : 'The "From" date must be on or before the "To" date.'}
              </p>
            )}
          </div>
        )}

        <button
          className="btn"
          type="button"
          onClick={apply}
          disabled={busy || (mode === 'custom' && customInvalid)}
        >
          {busy ? 'Counting…' : 'Apply and count'}
        </button>
      </div>
    </section>
  );
}
