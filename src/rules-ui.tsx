import { useState } from 'react';
import { DEFAULT_RULES, formatCr, sameRules } from '../shared/rules.ts';
import type { Role, Rules } from '../shared/types.ts';
import { ROLES } from '../shared/types.ts';
import { useKey } from './ui.tsx';

/** Same checks the server makes; returns a message or null. */
export function rulesProblem(r: Rules): string | null {
  const sum = ROLES.reduce((n, role) => n + r.roleMin[role], 0);
  if (sum > r.xiSize) return `Role minimums need ${sum} places, but the XI has ${r.xiSize}.`;
  if (r.xiSize > r.maxSquad) return `The XI (${r.xiSize}) is bigger than the squad limit (${r.maxSquad}).`;
  if (r.poolPerTeam > 0 && r.poolPerTeam < r.xiSize) {
    return `The auction has ${r.poolPerTeam} players per team, fewer than the XI (${r.xiSize}).`;
  }
  return null;
}

/** The XI as a row of places: role minimums in colour, the rest free choice. */
export function XiPlaces({ rules, showHeader }: { rules: Rules; showHeader?: boolean }) {
  const fixed: Role[] = ROLES.flatMap((role) => Array<Role>(rules.roleMin[role]).fill(role));
  const total = Math.max(rules.xiSize, fixed.length);
  const bad = fixed.length > rules.xiSize;
  return (
    <div className={`meter ${bad ? 'bad' : ''}`}>
      {showHeader && (
        <div className="meter-top">
          Your XI: {fixed.length} of {rules.xiSize} places set by role minimums
          {!bad && <span>{rules.xiSize - fixed.length} free choice</span>}
        </div>
      )}
      <div className="slots" style={{ '--n': total } as React.CSSProperties}>
        {Array.from({ length: total }, (_, i) =>
          fixed[i] ? (
            <span key={i} className={`slot ${fixed[i]} ${i >= rules.xiSize ? 'over' : ''}`}>
              {fixed[i]}
            </span>
          ) : (
            <span key={i} className="slot">
              any
            </span>
          ),
        )}
      </div>
    </div>
  );
}

const STEP_TITLES = ['Buy', 'Pick your XI', 'Win'];
const STEP_COUNT = STEP_TITLES.length;

/**
 * "How this game works" for every player: three short pages, the fine print behind "Full rules",
 * and the host's changes highlighted. `finish` replaces the last page's button (e.g. Create / Join).
 */
export function RulesCard({ rules, onClose, finish }: { rules: Rules; onClose?: () => void; finish?: React.ReactNode }) {
  const n = (isChanged: boolean, text: string) => <span className={`num ${isChanged ? 'changed' : ''}`}>{text}</span>;
  const d = DEFAULT_RULES;
  const rolesChanged = ROLES.some((r) => rules.roleMin[r] !== d.roleMin[r]);
  const [page, setPage] = useState(0);
  const last = STEP_COUNT - 1;

  const steps = [
    <li key="buy">
      <h3>Buy</h3>
      <ul className="key-points">
        <li>
          Every team gets {n(rules.purse !== d.purse, formatCr(rules.purse))} and can buy up to{' '}
          {n(rules.maxSquad !== d.maxSquad, `${rules.maxSquad} players`)}.
        </li>
        <li>Players come up one at a time. Nobody knows who is next.</li>
        <li>
          The {n(rules.timerSec !== d.timerSec, `${rules.timerSec} s`)} clock starts over on every bid. When it runs out, the
          highest bidder buys the player.
        </li>
      </ul>
      <details className="fine-print">
        <summary>Full rules</summary>
        <ul>
          <li>Each bid adds ₹20 L (under ₹2 Cr), ₹25 L (under ₹5 Cr) or ₹50 L (above). That's faster than the real auction.</li>
          {rules.setBreakSec > 0 && (
            <li>
              Between sets there's a {n(rules.setBreakSec !== d.setBreakSec, `${rules.setBreakSec} s`)} break to check your squad
              and plan.
            </li>
          )}
          <li>Players nobody buys come back once at the end, in the accelerated round.</li>
        </ul>
      </details>
    </li>,
    <li key="xi">
      <h3>Pick your XI</h3>
      <ul className="key-points">
        <li>
          After the auction, choose {n(rules.xiSize !== d.xiSize, `${rules.xiSize} players`)} from your squad. Only they score.
        </li>
        <li>
          At most {n(rules.maxOverseasInXI !== d.maxOverseasInXI, `${rules.maxOverseasInXI} overseas`)} (✈) in the XI.
        </li>
        <li>At least {n(rolesChanged, ROLES.map((r) => `${rules.roleMin[r]} ${r}`).join(', '))}:</li>
      </ul>
      <XiPlaces rules={rules} />
    </li>,
    <li key="win">
      <h3>Win</h3>
      <ul className="key-points">
        <li>The XI with the most points wins. Everyone can see every player's points.</li>
        <li>Tie: the team with more money left wins.</li>
        <li>An XI that breaks a rule can't win, and nobody checks it for you before the reveal.</li>
      </ul>
    </li>,
  ];

  return (
    <section className="box how" aria-label="How this game works">
      <div className="how-head">
        <h2>How this game works</h2>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label="Close rules" autoFocus>
            ✕
          </button>
        )}
      </div>
      {!sameRules(rules, d) && <p className="changed-note">The highlighted rules differ from the standard game.</p>}
      <ol className="steps" style={{ counterReset: `step ${page}` }} aria-live="polite">
        {steps[page]}
      </ol>
      <div className="walk-nav">
        <button className="btn" onClick={() => setPage(page - 1)} disabled={page === 0}>
          Back
        </button>
        <span className="walk-count">
          {page + 1} of {STEP_COUNT}
        </span>
        {page < last ? (
          <button className="btn btn-dark" onClick={() => setPage(page + 1)}>
            Next: {STEP_TITLES[page + 1]}
          </button>
        ) : finish ? (
          finish
        ) : onClose ? (
          <button className="btn btn-dark" onClick={onClose}>
            Got it
          </button>
        ) : (
          <button className="btn" onClick={() => setPage(0)}>
            Start again
          </button>
        )}
      </div>
    </section>
  );
}

/** A button that opens the rules card in a popup; Esc or a click outside closes it. */
export function RulesButton({
  rules,
  label = 'Rules',
  finish,
}: {
  rules: Rules;
  label?: string;
  /** Buttons for the last page; called with a function that closes the popup. */
  finish?: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useKey('Escape', close, open);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && close()}>
          <RulesCard rules={rules} onClose={close} finish={finish?.(close)} />
        </div>
      )}
    </>
  );
}

interface Control {
  label: string;
  hint: string;
  kind: 'slider' | 'stepper';
  /** A fixed minimum, or one that depends on the other rules. */
  min: number | ((r: Rules) => number);
  max: number;
  step: number;
  get: (r: Rules) => number;
  set: (r: Rules, v: number) => Rules;
  show: (v: number) => string;
}

const roleControl = (role: Role, label: string): Control => ({
  label,
  hint: `At least this many ${label.toLowerCase()} in every XI`,
  kind: 'stepper',
  min: 0,
  max: 6,
  step: 1,
  get: (r) => r.roleMin[role],
  set: (r, v) => ({ ...r, roleMin: { ...r.roleMin, [role]: v } }),
  show: String,
});

type TabId = 'money' | 'squad' | 'xi' | 'auction';

const TABS: { id: TabId; title: string; controls: Control[] }[] = [
  {
    id: 'money',
    title: 'Money',
    controls: [
      {
        label: 'Purse per team',
        hint: 'What each team can spend in the whole auction',
        kind: 'slider',
        min: 5000,
        max: 20000,
        step: 500,
        get: (r) => r.purse,
        set: (r, v) => ({ ...r, purse: v }),
        show: formatCr,
      },
    ],
  },
  {
    id: 'squad',
    title: 'Squad',
    controls: [
      {
        label: 'Max players bought',
        hint: 'A team can’t bid once its squad is this big. At least the XI size',
        kind: 'stepper',
        min: (r) => r.xiSize,
        max: 25,
        step: 1,
        get: (r) => r.maxSquad,
        set: (r, v) => ({ ...r, maxSquad: v }),
        show: String,
      },
      {
        label: 'Players in the auction, per team',
        hint: 'More players means more choice and a longer auction. At least the XI size',
        kind: 'stepper',
        min: (r) => r.xiSize,
        max: 25,
        step: 1,
        get: (r) => r.poolPerTeam,
        set: (r, v) => ({ ...r, poolPerTeam: v }),
        show: String,
      },
    ],
  },
  {
    id: 'xi',
    title: 'Playing XI',
    controls: [
      {
        label: 'Players in the XI',
        hint: 'Only these players score',
        kind: 'stepper',
        min: 5,
        max: 11,
        step: 1,
        get: (r) => r.xiSize,
        set: (r, v) => ({ ...r, xiSize: v }),
        show: String,
      },
      {
        label: 'Max overseas in the XI',
        hint: 'Squads can have more; only the XI is limited',
        kind: 'stepper',
        min: 0,
        max: 8,
        step: 1,
        get: (r) => r.maxOverseasInXI,
        set: (r, v) => ({ ...r, maxOverseasInXI: v }),
        show: String,
      },
      roleControl('WK', 'Keepers'),
      roleControl('BAT', 'Batters'),
      roleControl('AR', 'All-rounders'),
      roleControl('BOWL', 'Bowlers'),
    ],
  },
  {
    id: 'auction',
    title: 'Auction',
    controls: [
      {
        label: 'Bid clock',
        hint: 'Starts over on every bid. Shorter is faster and tenser',
        kind: 'slider',
        min: 5,
        max: 30,
        step: 1,
        get: (r) => r.timerSec,
        set: (r, v) => ({ ...r, timerSec: v }),
        show: (v) => `${v} s`,
      },
      {
        label: 'Break between sets',
        hint: 'Breathing space before each new set opens, to check squads and plan',
        kind: 'slider',
        min: 0,
        max: 60,
        step: 5,
        get: (r) => r.setBreakSec,
        set: (r, v) => ({ ...r, setBreakSec: v }),
        show: (v) => (v === 0 ? 'Off' : `${v} s`),
      },
    ],
  },
];

/** The rules in one sentence, for the create-room summary. */
export function rulesSummary(r: Rules): string {
  return `${formatCr(r.purse)} per team, squads of up to ${r.maxSquad}, an XI of ${r.xiSize} with at most ${r.maxOverseasInXI} overseas, a ${r.timerSec} s bid clock, and ${r.setBreakSec ? `a ${r.setBreakSec} s break between sets` : 'no break between sets'}.`;
}

/** The host's rule editor: one tab per topic. Values that differ from `base` (the chosen mode) are highlighted. */
export function RulesEditor({ rules, base, onChange }: { rules: Rules; base: Rules; onChange: (r: Rules) => void }) {
  const [tab, setTab] = useState<TabId>('money');
  const current = TABS.find((t) => t.id === tab)!;
  const problem = rulesProblem(rules);
  const isChanged = (c: Control) => c.get(rules) !== c.get(base);

  return (
    <div className="editor">
      <div className="tabs" role="tablist" aria-label="Rule topics">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls={`panel-${t.id}`}
            className="tab"
            onClick={() => setTab(t.id)}
          >
            {t.title}
            {t.id === 'xi' && problem && <span className="tab-flag bad" aria-label="needs fixing" />}
          </button>
        ))}
      </div>

      <div className="tab-panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {current.controls.map((c) => (
          <RuleControl key={c.label} control={c} rules={rules} changed={isChanged(c)} onChange={onChange} />
        ))}
        {tab === 'xi' && (
          <div className="editor-meter">
            <XiPlaces rules={rules} showHeader />
          </div>
        )}
      </div>
    </div>
  );
}

function RuleControl({
  control: c,
  rules,
  changed,
  onChange,
}: {
  control: Control;
  rules: Rules;
  changed: boolean;
  onChange: (r: Rules) => void;
}) {
  const id = `rule-${c.label.replace(/\W+/g, '-').toLowerCase()}`;
  const value = c.get(rules);
  const min = typeof c.min === 'function' ? c.min(rules) : c.min;
  const set = (v: number) => onChange(c.set(rules, Math.min(c.max, Math.max(min, v))));
  return (
    <div className={`control is-${c.kind}`}>
      <div className="control-text">
        <label htmlFor={id}>{c.label}</label>
        <small>{c.hint}</small>
      </div>
      {c.kind === 'stepper' ? (
        <div className="stepper">
          <button type="button" className="step-btn" onClick={() => set(value - c.step)} disabled={value <= min} aria-label={`Fewer: ${c.label}`}>
            −
          </button>
          <output id={id} className={`slider-value ${changed ? 'is-changed' : ''}`} aria-live="polite">
            {c.show(value)}
          </output>
          <button type="button" className="step-btn" onClick={() => set(value + c.step)} disabled={value >= c.max} aria-label={`More: ${c.label}`}>
            +
          </button>
        </div>
      ) : (
        <div className="control-slider">
          <span className={`slider-value ${changed ? 'is-changed' : ''}`}>{c.show(value)}</span>
          <input
            id={id}
            type="range"
            min={min}
            max={c.max}
            step={c.step}
            value={value}
            aria-valuetext={c.show(value)}
            style={{ '--fill': `${((value - min) / (c.max - min)) * 100}%` } as React.CSSProperties}
            onChange={(e) => set(Number(e.target.value))}
          />
        </div>
      )}
    </div>
  );
}
