import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Panel, PrimaryButton, StatCard } from '../../components/UiPrimitives';

/* 1. EMI Calculator (With Visual Principal vs Interest Bar) */
const EmiCalculator: React.FC = () => {
  const [p, setP] = useState(500000);
  const [rate, setRate] = useState(8.5);
  const [years, setYears] = useState(5);
  const r = rate / 12 / 100, n = Math.max(1, years * 12);
  const emi = r === 0 ? p / n : (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const total = emi * n;
  const interest = Math.max(0, total - p);
  const principalPct = total > 0 ? (p / total) * 100 : 100;

  return (
    <Panel title="Loan & EMI Calculator">
      <div className="grid gap-3 sm:grid-cols-3 text-xs mb-5">
        <label>Principal Amount<input type="number" value={p} onChange={(e) => setP(Number(e.target.value))} className="mt-1 w-full px-3 py-2" /></label>
        <label>Interest Rate (% / year)<input type="number" step={0.1} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="mt-1 w-full px-3 py-2" /></label>
        <label>Loan Tenure (Years)<input type="number" min={1} value={years} onChange={(e) => setYears(Math.max(1, Number(e.target.value)))} className="mt-1 w-full px-3 py-2" /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 mb-4">
        <StatCard label="Monthly EMI" value={emi.toFixed(2)} />
        <StatCard label="Total Interest" value={interest.toFixed(2)} accent="text-amber-500" />
        <StatCard label="Total Payable" value={total.toFixed(2)} accent="text-emerald-500" />
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="flex justify-between font-semibold">
          <span>Principal ({principalPct.toFixed(1)}%)</span>
          <span>Interest ({(100 - principalPct).toFixed(1)}%)</span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full border border-[var(--border-app)] bg-amber-400">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${principalPct}%` }} />
        </div>
      </div>
    </Panel>
  );
};

/* 2. Attendance Calculator (Visual Gauge + Quick Simulation Buttons) */
const AttendanceCalculator: React.FC = () => {
  const [attended, setAttended] = useState(32);
  const [total, setTotal] = useState(40);
  const [target, setTarget] = useState(75);

  const currentPct = total > 0 ? Math.min(100, (attended / total) * 100) : 0;
  const t = target / 100;
  let advice = '';
  if (currentPct >= target) {
    const canSkip = Math.floor((attended - t * total) / t);
    advice = `Safe! You can skip ${Math.max(0, canSkip)} upcoming class(es) and still keep ${target}%.`;
  } else {
    const mustAttend = Math.ceil((t * total - attended) / Math.max(0.01, 1 - t));
    advice = `Below target! Attend the next ${Math.max(1, mustAttend)} consecutive class(es) to reach ${target}%.`;
  }

  return (
    <Panel
      title="Student Attendance & Bunk Planner"
      right={
        <div className="flex gap-2 text-xs">
          <button onClick={() => { setAttended((a) => a + 1); setTotal((tot) => tot + 1); }} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2.5 py-1 font-bold">+1 Attended</button>
          <button onClick={() => setTotal((tot) => tot + 1)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2.5 py-1 font-bold">+1 Missed</button>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3 text-xs mb-5">
        <label>Classes Attended<input type="number" min={0} value={attended} onChange={(e) => setAttended(Math.max(0, Number(e.target.value)))} className="mt-1 w-full px-3 py-2" /></label>
        <label>Total Classes Held<input type="number" min={1} value={total} onChange={(e) => setTotal(Math.max(1, Number(e.target.value)))} className="mt-1 w-full px-3 py-2" /></label>
        <label>Target Requirement (%)<input type="number" min={1} max={99} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="mt-1 w-full px-3 py-2" /></label>
      </div>

      {/* Visual Target Gauge */}
      <div className="mb-4 space-y-1.5">
        <div className="relative h-4 w-full overflow-hidden rounded-full border border-[var(--border-app)] bg-[var(--bg-muted)]">
          <div className={`h-full transition-all ${currentPct >= target ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${currentPct}%` }} />
          <div className="absolute top-0 bottom-0 w-0.5 bg-zinc-900 dark:bg-white" style={{ left: `${target}%` }} title={`Target ${target}%`} />
        </div>
      </div>

      <div className={`rounded-xl border p-4 text-center ${currentPct >= target ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/40 bg-rose-500/10'}`}>
        <div className="text-3xl font-black font-mono">{currentPct.toFixed(2)}%</div>
        <div className="mt-1 text-sm font-semibold">{advice}</div>
      </div>
    </Panel>
  );
};

/* 3. Currency Converter */
const RATES_USD: Record<string, number> = { USD: 1, INR: 84.5, EUR: 0.92, GBP: 0.79, JPY: 154.0, CAD: 1.39, AUD: 1.52, AED: 3.67 };
const CurrencyConverter: React.FC = () => {
  const [amount, setAmount] = useState(100);
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('INR');
  const [customRate, setCustomRate] = useState('');

  const defaultRate = RATES_USD[to] / RATES_USD[from];
  const activeRate = customRate ? Number(customRate) : defaultRate;
  const converted = amount * (Number.isFinite(activeRate) ? activeRate : 0);

  return (
    <Panel title="Offline Currency Converter">
      <div className="grid gap-3 sm:grid-cols-4 text-xs mb-4">
        <label>Amount<input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="mt-1 w-full px-3 py-2" /></label>
        <label>From<select value={from} onChange={(e) => { setFrom(e.target.value); setCustomRate(''); }} className="mt-1 w-full px-3 py-2">{Object.keys(RATES_USD).map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>To<select value={to} onChange={(e) => { setTo(e.target.value); setCustomRate(''); }} className="mt-1 w-full px-3 py-2">{Object.keys(RATES_USD).map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>Custom Rate<input type="number" step="any" value={customRate} onChange={(e) => setCustomRate(e.target.value)} placeholder={defaultRate.toFixed(4)} className="mt-1 w-full px-3 py-2" /></label>
      </div>
      <div className="rounded-xl border border-[var(--border-app)] bg-[var(--bg-muted)] p-5 text-center">
        <div style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">1 {from} = {activeRate.toFixed(4)} {to}</div>
        <div className="mt-1 text-3xl font-black font-mono">{converted.toFixed(2)} {to}</div>
      </div>
    </Panel>
  );
};

/* 4. Unit Converter */
const UNITS: Record<string, Record<string, number>> = {
  Length: { Meter: 1, Kilometer: 1000, Centimeter: 0.01, Mile: 1609.344, Foot: 0.3048, Inch: 0.0254 },
  Weight: { Kilogram: 1, Gram: 0.001, Pound: 0.453592, Ounce: 0.0283495 },
  Speed: { 'km/h': 0.277778, mph: 0.44704, 'm/s': 1 },
  Volume: { Liter: 1, Milliliter: 0.001, Gallon: 3.78541 },
  Data: { MB: 1, KB: 1 / 1024, GB: 1024, TB: 1024 * 1024 },
};
const UnitConverter: React.FC = () => {
  const [group, setGroup] = useState('Length');
  const keys = Object.keys(UNITS[group]);
  const [from, setFrom] = useState(keys[0]);
  const [to, setTo] = useState(keys[1]);
  const [val, setVal] = useState(1);

  const changeGroup = (g: string) => { setGroup(g); const k = Object.keys(UNITS[g]); setFrom(k[0]); setTo(k[1]); };
  const res = (val * (UNITS[group][from] || 1)) / (UNITS[group][to] || 1);

  return (
    <Panel title="All-in-One Unit Converter">
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        {Object.keys(UNITS).map((g) => (
          <button key={g} onClick={() => changeGroup(g)} style={group === g ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : { backgroundColor: 'var(--bg-muted)' }} className="v-btn px-3 py-1.5 font-bold">{g}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <input type="number" value={val} onChange={(e) => setVal(Number(e.target.value))} className="px-3 py-2" />
        <select value={from} onChange={(e) => setFrom(e.target.value)} className="px-3 py-2">{keys.map((k) => <option key={k}>{k}</option>)}</select>
        <select value={to} onChange={(e) => setTo(e.target.value)} className="px-3 py-2">{keys.map((k) => <option key={k}>{k}</option>)}</select>
      </div>
      <div className="mt-4 rounded-xl border border-[var(--border-app)] bg-[var(--bg-muted)] p-4 text-center text-2xl font-black font-mono">{val} {from} = {Number(res.toFixed(6))} {to}</div>
    </Panel>
  );
};

/* 5. Percentage Calculator */
const PercentageCalculator: React.FC = () => {
  const [p, setP] = useState(20);
  const [val, setVal] = useState(250);
  const [a, setA] = useState(80);
  const [b, setB] = useState(100);
  const diffPct = a !== 0 ? ((b - a) / a) * 100 : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Percentage & Discount">
        <div className="flex items-center gap-2 text-xs mb-3">
          <input type="number" value={p} onChange={(e) => setP(Number(e.target.value))} className="w-20 px-3 py-2" />
          <span>% of</span>
          <input type="number" value={val} onChange={(e) => setVal(Number(e.target.value))} className="w-28 px-3 py-2" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <StatCard label={`${p}% Value`} value={((p / 100) * val).toFixed(2)} />
          <StatCard label={`After ${p}% Off`} value={(val * (1 - p / 100)).toFixed(2)} accent="text-emerald-500" />
        </div>
      </Panel>
      <Panel title="Percentage Change">
        <div className="flex items-center gap-2 text-xs mb-3">
          <span>From</span><input type="number" value={a} onChange={(e) => setA(Number(e.target.value))} className="w-24 px-3 py-2" />
          <span>To</span><input type="number" value={b} onChange={(e) => setB(Number(e.target.value))} className="w-24 px-3 py-2" />
        </div>
        <StatCard label="Net Change" value={`${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`} accent={diffPct >= 0 ? 'text-emerald-500' : 'text-rose-500'} />
      </Panel>
    </div>
  );
};

/* 6. CGPA / GPA Calculator */
const CgpaCalculator: React.FC = () => {
  const [courses, setCourses] = useState([
    { name: 'Mathematics', credits: 4, grade: 9 },
    { name: 'Computer Science', credits: 4, grade: 10 },
    { name: 'Physics', credits: 3, grade: 8 },
  ]);

  const totalCredits = courses.reduce((s, c) => s + c.credits, 0);
  const gpa = totalCredits > 0 ? courses.reduce((s, c) => s + c.credits * c.grade, 0) / totalCredits : 0;

  return (
    <Panel title="CGPA / SGPA Calculator" right={<PrimaryButton onClick={() => setCourses((p) => [...p, { name: `Course ${p.length + 1}`, credits: 3, grade: 8 }])} icon={<Plus className="h-3.5 w-3.5" />}>Add Subject</PrimaryButton>}>
      <div className="space-y-2 text-xs mb-4">
        {courses.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-12 items-center">
            <input value={c.name} onChange={(e) => setCourses((p) => p.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} className="sm:col-span-6 px-3 py-1.5" />
            <label className="sm:col-span-2 flex items-center gap-1">Cr:<input type="number" min={1} value={c.credits} onChange={(e) => setCourses((p) => p.map((x, idx) => idx === i ? { ...x, credits: Number(e.target.value) } : x))} className="w-full px-2 py-1.5" /></label>
            <label className="sm:col-span-3 flex items-center gap-1">Grade:<input type="number" step={0.1} value={c.grade} onChange={(e) => setCourses((p) => p.map((x, idx) => idx === i ? { ...x, grade: Number(e.target.value) } : x))} className="w-full px-2 py-1.5" /></label>
            <button onClick={() => setCourses((p) => p.filter((_, idx) => idx !== i))} className="text-rose-500 justify-self-center"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="Total Credits" value={totalCredits} />
        <StatCard label="Calculated GPA / CGPA" value={gpa.toFixed(2)} accent="text-emerald-500" />
      </div>
    </Panel>
  );
};

export default function CalculatorsToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'emi-calculator': return <EmiCalculator />;
    case 'attendance-calc': return <AttendanceCalculator />;
    case 'currency-calc': return <CurrencyConverter />;
    case 'unit-calc': return <UnitConverter />;
    case 'percentage-calc': return <PercentageCalculator />;
    case 'cgpa-calc': return <CgpaCalculator />;
    default: return <EmiCalculator />;
  }
}
