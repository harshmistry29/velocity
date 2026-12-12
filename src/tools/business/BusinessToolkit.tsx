import React, { useState } from 'react';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { Plus, Trash2 } from 'lucide-react';
import { Panel, PrimaryButton, StatCard } from '../../components/UiPrimitives';
import { downloadBlob, downloadText } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { readLocal, writeLocal } from '../../utils/storage';

/* Shared PDF Document Builder for Invoice, Quotation & Receipt */
interface LineItem { desc: string; qty: number; price: number; }
const CommercialDocBuilder: React.FC<{ docType: 'INVOICE' | 'QUOTATION' | 'RECEIPT' }> = ({ docType }) => {
  const [docNo, setDocNo] = useState(`${docType.slice(0, 3)}-2026-001`);
  const [from, setFrom] = useState('Velocity Studio');
  const [to, setTo] = useState('Acme Client');
  const [currency, setCurrency] = useState('$');
  const [taxRate, setTaxRate] = useState(18);
  const [notes, setNotes] = useState(docType === 'QUOTATION' ? 'Valid for 30 days.' : docType === 'RECEIPT' ? 'Payment received in full. Thank you!' : 'Payment due within 14 days.');
  const [items, setItems] = useState<LineItem[]>([
    { desc: 'Design & Consultation', qty: 1, price: 500 },
    { desc: 'Implementation Package', qty: 2, price: 250 },
  ]);

  const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
  const tax = (subtotal * taxRate) / 100;
  const total = subtotal + tax;

  const exportPdf = async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const reg = await doc.embedFont(StandardFonts.Helvetica);

    page.drawText(docType, { x: 48, y: 780, size: 24, font: bold, color: rgb(0.31, 0.27, 0.9) });
    page.drawText(`#${docNo}`, { x: 48, y: 758, size: 11, font: reg, color: rgb(0.4, 0.45, 0.55) });
    page.drawText(`Date: ${new Date().toLocaleDateString()}`, { x: 420, y: 780, size: 10, font: reg });

    page.drawText('From:', { x: 48, y: 720, size: 10, font: bold });
    page.drawText(from, { x: 48, y: 704, size: 11, font: reg });
    page.drawText('Bill To:', { x: 320, y: 720, size: 10, font: bold });
    page.drawText(to, { x: 320, y: 704, size: 11, font: reg });

    let y = 655;
    page.drawRectangle({ x: 48, y: y - 6, width: 499, height: 22, color: rgb(0.94, 0.95, 0.98) });
    page.drawText('Description', { x: 56, y, size: 10, font: bold });
    page.drawText('Qty', { x: 340, y, size: 10, font: bold });
    page.drawText('Price', { x: 400, y, size: 10, font: bold });
    page.drawText('Total', { x: 480, y, size: 10, font: bold });

    y -= 26;
    for (const it of items) {
      page.drawText(it.desc.slice(0, 48), { x: 56, y, size: 10, font: reg });
      page.drawText(String(it.qty), { x: 340, y, size: 10, font: reg });
      page.drawText(`${currency}${it.price.toFixed(2)}`, { x: 400, y, size: 10, font: reg });
      page.drawText(`${currency}${(it.qty * it.price).toFixed(2)}`, { x: 480, y, size: 10, font: bold });
      y -= 22;
    }

    y -= 18;
    page.drawText(`Subtotal: ${currency}${subtotal.toFixed(2)}`, { x: 400, y, size: 10, font: reg });
    y -= 18;
    page.drawText(`Tax (${taxRate}%): ${currency}${tax.toFixed(2)}`, { x: 400, y, size: 10, font: reg });
    y -= 22;
    page.drawText(`Total: ${currency}${total.toFixed(2)}`, { x: 400, y, size: 14, font: bold, color: rgb(0.1, 0.5, 0.35) });
    y -= 40;
    page.drawText(`Notes: ${notes}`, { x: 48, y, size: 10, font: reg, color: rgb(0.4, 0.45, 0.52) });

    downloadBlob(pdfBytesToBlob(await doc.save()), `${docNo.toLowerCase()}.pdf`);
  };

  return (
    <div className="space-y-4">
      <Panel title={`${docType} Details`} right={<PrimaryButton onClick={exportPdf}>Export {docType} PDF</PrimaryButton>}>
        <div className="grid gap-3 sm:grid-cols-4 text-xs mb-4">
          <label>Number<input value={docNo} onChange={(e) => setDocNo(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
          <label>From (Business)<input value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
          <label>Client Name<input value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
          <div className="grid grid-cols-2 gap-2">
            <label>Symbol<input value={currency} onChange={(e) => setCurrency(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
            <label>Tax %<input type="number" value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
          </div>
        </div>
        <div className="space-y-2 text-xs">
          {items.map((it, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-12 items-center">
              <input value={it.desc} onChange={(e) => setItems((p) => p.map((x, idx) => idx === i ? { ...x, desc: e.target.value } : x))} placeholder="Item description" className="sm:col-span-6 rounded-lg border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-1.5" />
              <input type="number" value={it.qty} onChange={(e) => setItems((p) => p.map((x, idx) => idx === i ? { ...x, qty: Number(e.target.value) } : x))} className="sm:col-span-2 rounded-lg border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-1.5" />
              <input type="number" value={it.price} onChange={(e) => setItems((p) => p.map((x, idx) => idx === i ? { ...x, price: Number(e.target.value) } : x))} className="sm:col-span-3 rounded-lg border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-1.5" />
              <button onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))} className="text-rose-400 justify-self-center"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <button onClick={() => setItems((p) => [...p, { desc: 'New Service', qty: 1, price: 100 }])} className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold pt-1"><Plus className="h-3.5 w-3.5" /> Add Line Item</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4 text-xs">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full sm:w-auto sm:flex-1 sm:min-w-[240px] rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <div className="text-right">
            <div className="text-slate-400">Subtotal: {currency}{subtotal.toFixed(2)} • Tax: {currency}{tax.toFixed(2)}</div>
            <div className="text-xl font-black text-emerald-400">Total: {currency}{total.toFixed(2)}</div>
          </div>
        </div>
      </Panel>
    </div>
  );
};

/* 4. Income & Expense Ledger */
interface LedgerEntry { id: string; title: string; amount: number; type: 'income' | 'expense'; date: string; }
const ExpenseManager: React.FC = () => {
  const [entries, setEntries] = useState<LedgerEntry[]>(() => readLocal('vel_ledger', []));
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(100);
  const [type, setType] = useState<'income' | 'expense'>('expense');

  const save = (next: LedgerEntry[]) => { setEntries(next); writeLocal('vel_ledger', next); };
  const inc = entries.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0);
  const exp = entries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Total Income" value={inc.toFixed(2)} accent="text-emerald-400" />
        <StatCard label="Total Expenses" value={exp.toFixed(2)} accent="text-rose-400" />
        <StatCard label="Net Balance" value={(inc - exp).toFixed(2)} accent="text-[var(--accent)]" />
      </div>
      <Panel title="Add Entry">
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Description..." className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-28 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <select value={type} onChange={(e) => setType(e.target.value as 'income' | 'expense')} className="rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2">
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
          <PrimaryButton onClick={() => { if (!title.trim()) return; save([{ id: crypto.randomUUID(), title, amount, type, date: new Date().toLocaleDateString() }, ...entries]); setTitle(''); }} icon={<Plus className="h-3.5 w-3.5" />}>Add</PrimaryButton>
        </div>
      </Panel>
      <Panel title="Transactions" right={<button onClick={() => downloadText(['Date,Title,Type,Amount', ...entries.map((e) => `${e.date},"${e.title}",${e.type},${e.amount}`)].join('\n'), 'ledger.csv')} className="text-xs text-[var(--accent)] font-semibold">Export CSV</button>}>
        <div className="space-y-1.5 text-xs">
          {entries.map((e) => (
            <div key={e.id} className="flex items-center justify-between rounded bg-[var(--bg-muted)] px-3 py-2">
              <span><strong>{e.title}</strong> <span className="text-slate-400">({e.date})</span></span>
              <div className="flex items-center gap-3">
                <span className={`font-mono font-bold ${e.type === 'income' ? 'text-emerald-400' : 'text-rose-400'}`}>{e.type === 'income' ? '+' : '-'}{e.amount.toFixed(2)}</span>
                <button onClick={() => save(entries.filter((x) => x.id !== e.id))} className="text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 5. GST / VAT Tax Calculator */
const GstVatCalc: React.FC = () => {
  const [amount, setAmount] = useState(1000);
  const [rate, setRate] = useState(18);
  const [mode, setMode] = useState<'exclusive' | 'inclusive'>('exclusive');

  const net = mode === 'exclusive' ? amount : amount / (1 + rate / 100);
  const tax = mode === 'exclusive' ? (amount * rate) / 100 : amount - net;
  const gross = net + tax;

  return (
    <Panel title="GST / VAT Calculator">
      <div className="flex flex-wrap gap-4 text-xs mb-5">
        <label>Amount<input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="mt-1 block w-36 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <label>Tax Rate (%)<input type="number" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="mt-1 block w-28 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <div className="flex items-end gap-2">
          <button onClick={() => setMode('exclusive')} className={`rounded-xl px-3 py-2 font-semibold ${mode === 'exclusive' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-app)]'}`}>Add Tax (+GST)</button>
          <button onClick={() => setMode('inclusive')} className={`rounded-xl px-3 py-2 font-semibold ${mode === 'inclusive' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-app)]'}`}>Extract Tax (Inclusive)</button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="Net Price" value={net.toFixed(2)} />
        <StatCard label={`Total Tax (${rate}%)`} value={tax.toFixed(2)} accent="text-amber-400" />
        <StatCard label="CGST / SGST (50/50)" value={`${(tax / 2).toFixed(2)} + ${(tax / 2).toFixed(2)}`} accent="text-cyan-400" />
        <StatCard label="Grand Total" value={gross.toFixed(2)} accent="text-emerald-400" />
      </div>
    </Panel>
  );
};

/* 6. Profit & Margin Calculator */
const ProfitMarginCalc: React.FC = () => {
  const [cost, setCost] = useState(60);
  const [sell, setSell] = useState(100);
  const profit = sell - cost;
  const margin = sell > 0 ? (profit / sell) * 100 : 0;
  const markup = cost > 0 ? (profit / cost) * 100 : 0;

  return (
    <Panel title="Profit, Margin & Markup Calculator">
      <div className="grid gap-4 sm:grid-cols-2 text-xs mb-5">
        <label>Cost Price<input type="number" value={cost} onChange={(e) => setCost(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <label>Selling Price<input type="number" value={sell} onChange={(e) => setSell(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Gross Profit" value={profit.toFixed(2)} accent={profit >= 0 ? 'text-emerald-400' : 'text-rose-400'} />
        <StatCard label="Profit Margin %" value={`${margin.toFixed(2)}%`} accent="text-[var(--accent)]" />
        <StatCard label="Markup %" value={`${markup.toFixed(2)}%`} accent="text-amber-400" />
      </div>
    </Panel>
  );
};

/* 7. Inventory Manager */
interface StockItem { id: string; sku: string; name: string; qty: number; price: number; }
const InventoryManager: React.FC = () => {
  const [items, setItems] = useState<StockItem[]>(() => readLocal('vel_inventory', [{ id: '1', sku: 'SKU-01', name: 'USB-C Hub', qty: 12, price: 29 }]));
  const [sku, setSku] = useState(''); const [name, setName] = useState(''); const [qty, setQty] = useState(10); const [price, setPrice] = useState(25);
  const save = (n: StockItem[]) => { setItems(n); writeLocal('vel_inventory', n); };

  return (
    <div className="space-y-4">
      <Panel title="Add Inventory SKU">
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" className="w-24 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Item Name" className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} placeholder="Qty" className="w-20 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} placeholder="Price" className="w-24 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <PrimaryButton onClick={() => { if (!name.trim()) return; save([{ id: crypto.randomUUID(), sku: sku || `SKU-${items.length + 1}`, name, qty, price }, ...items]); setSku(''); setName(''); }} icon={<Plus className="h-3.5 w-3.5" />}>Add</PrimaryButton>
        </div>
      </Panel>
      <Panel title={`Stock (${items.length} items • Value: ${items.reduce((s, i) => s + i.qty * i.price, 0).toFixed(2)})`} right={<button onClick={() => downloadText(['SKU,Name,Qty,Price', ...items.map((i) => `${i.sku},"${i.name}",${i.qty},${i.price}`)].join('\n'), 'inventory.csv')} className="text-xs text-[var(--accent)] font-semibold">CSV</button>}>
        <div className="space-y-1.5 text-xs">
          {items.map((i) => (
            <div key={i.id} className="flex items-center justify-between rounded bg-[var(--bg-muted)] px-3 py-2">
              <span><code className="text-slate-400 mr-2">{i.sku}</code><strong>{i.name}</strong> {i.qty <= 5 && <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-400">Low Stock</span>}</span>
              <div className="flex items-center gap-2">
                <button onClick={() => save(items.map((x) => x.id === i.id ? { ...x, qty: Math.max(0, x.qty - 1) } : x))} className="rounded bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5">-</button>
                <span className="font-mono w-8 text-center">{i.qty}</span>
                <button onClick={() => save(items.map((x) => x.id === i.id ? { ...x, qty: x.qty + 1 } : x))} className="rounded bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5">+</button>
                <button onClick={() => save(items.filter((x) => x.id !== i.id))} className="text-rose-400 ml-2"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 8. Mini CRM */
interface Contact { id: string; name: string; email: string; deal: number; stage: 'Lead' | 'Active' | 'Won'; }
const MiniCrm: React.FC = () => {
  const [contacts, setContacts] = useState<Contact[]>(() => readLocal('vel_crm', [{ id: '1', name: 'Priya Sharma', email: 'priya@studio.co', deal: 1200, stage: 'Active' }]));
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [deal, setDeal] = useState(500);
  const save = (n: Contact[]) => { setContacts(n); writeLocal('vel_crm', n); };

  return (
    <div className="space-y-4">
      <Panel title="Add Client / Lead">
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Client Name" className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email / Phone" className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input type="number" value={deal} onChange={(e) => setDeal(Number(e.target.value))} className="w-24 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <PrimaryButton onClick={() => { if (!name.trim()) return; save([{ id: crypto.randomUUID(), name, email, deal, stage: 'Lead' }, ...contacts]); setName(''); setEmail(''); }} icon={<Plus className="h-3.5 w-3.5" />}>Add</PrimaryButton>
        </div>
      </Panel>
      <Panel title={`Clients (${contacts.length})`} right={<button onClick={() => downloadText(['Name,Contact,Deal,Stage', ...contacts.map((c) => `"${c.name}","${c.email}",${c.deal},${c.stage}`)].join('\n'), 'crm.csv')} className="text-xs text-[var(--accent)] font-semibold">CSV</button>}>
        <div className="space-y-2 text-xs">
          {contacts.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 px-3 py-2">
              <div><strong>{c.name}</strong> <span className="text-slate-400">• {c.email}</span></div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-emerald-400">{c.deal}</span>
                <select value={c.stage} onChange={(e) => save(contacts.map((x) => x.id === c.id ? { ...x, stage: e.target.value as Contact['stage'] } : x))} className="rounded bg-zinc-100 dark:bg-zinc-800 px-2 py-1">
                  <option>Lead</option><option>Active</option><option>Won</option>
                </select>
                <button onClick={() => save(contacts.filter((x) => x.id !== c.id))} className="text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 9. Salary & CTC Calculator */
const SalaryCtcCalc: React.FC = () => {
  const [ctc, setCtc] = useState(1200000);
  const [pfPct, setPfPct] = useState(6);
  const [taxPct, setTaxPct] = useState(10);
  const [bonusPct, setBonusPct] = useState(8);

  const bonus = (ctc * bonusPct) / 100;
  const fixed = ctc - bonus;
  const pf = (fixed * pfPct) / 100;
  const tax = (fixed * taxPct) / 100;
  const netAnnual = fixed - pf - tax;

  return (
    <Panel title="Annual CTC → Monthly In-Hand Calculator">
      <div className="grid gap-3 sm:grid-cols-4 text-xs mb-5">
        <label>Annual CTC<input type="number" value={ctc} onChange={(e) => setCtc(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <label>Variable Bonus (%)<input type="number" value={bonusPct} onChange={(e) => setBonusPct(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <label>PF / Retirement (%)<input type="number" value={pfPct} onChange={(e) => setPfPct(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
        <label>Est. Income Tax (%)<input type="number" value={taxPct} onChange={(e) => setTaxPct(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Monthly In-Hand" value={Math.round(netAnnual / 12).toLocaleString()} accent="text-emerald-400" />
        <StatCard label="Annual Deductions (PF+Tax)" value={Math.round(pf + tax).toLocaleString()} accent="text-rose-400" />
        <StatCard label="Annual Variable Bonus" value={Math.round(bonus).toLocaleString()} accent="text-amber-400" />
      </div>
    </Panel>
  );
};

/* 10. Group Expense / Trip Splitter */
const TripSplitter: React.FC = () => {
  const [expenses, setExpenses] = useState<{ payer: string; amount: number; note: string }[]>([
    { payer: 'Alice', amount: 120, note: 'Dinner' },
    { payer: 'Bob', amount: 60, note: 'Cab' },
    { payer: 'Charlie', amount: 0, note: 'Joined' },
  ]);
  const [payer, setPayer] = useState(''); const [amount, setAmount] = useState(50); const [note, setNote] = useState('');

  const totals = new Map<string, number>();
  expenses.forEach((e) => totals.set(e.payer, (totals.get(e.payer) || 0) + e.amount));
  const people = [...totals.keys()];
  const grandTotal = [...totals.values()].reduce((a, b) => a + b, 0);
  const share = people.length ? grandTotal / people.length : 0;

  // Greedy minimum settlement transfers
  const debtors = people.map((p) => ({ p, bal: (totals.get(p) || 0) - share })).filter((x) => x.bal < -0.01).map((x) => ({ p: x.p, owe: -x.bal }));
  const creditors = people.map((p) => ({ p, bal: (totals.get(p) || 0) - share })).filter((x) => x.bal > 0.01).map((x) => ({ p: x.p, get: x.bal }));
  const settlements: string[] = [];
  let di = 0, ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const amt = Math.min(debtors[di].owe, creditors[ci].get);
    settlements.push(`${debtors[di].p} pays ${creditors[ci].p} ${amt.toFixed(2)}`);
    debtors[di].owe -= amt; creditors[ci].get -= amt;
    if (debtors[di].owe < 0.01) di++;
    if (creditors[ci].get < 0.01) ci++;
  }

  return (
    <div className="space-y-4">
      <Panel title="Add Shared Expense">
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={payer} onChange={(e) => setPayer(e.target.value)} placeholder="Who paid? (Name)" className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-24 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="For what?" className="flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2" />
          <PrimaryButton onClick={() => { if (!payer.trim()) return; setExpenses((p) => [...p, { payer: payer.trim(), amount, note }]); setPayer(''); setNote(''); }} icon={<Plus className="h-3.5 w-3.5" />}>Add</PrimaryButton>
        </div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Expenses (${people.length} people • Total ${grandTotal.toFixed(2)} • ${share.toFixed(2)}/each)`}>
          <div className="space-y-1.5 text-xs">
            {expenses.map((e, i) => (
              <div key={i} className="flex justify-between rounded bg-[var(--bg-muted)] px-3 py-1.5">
                <span><strong>{e.payer}</strong> ({e.note || 'Expense'})</span>
                <div className="flex gap-2"><span>{e.amount.toFixed(2)}</span><button onClick={() => setExpenses((p) => p.filter((_, idx) => idx !== i))} className="text-rose-400">×</button></div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Minimum Settlements">
          {settlements.length === 0 ? <p className="text-xs text-emerald-400">All settled up!</p> : (
            <div className="space-y-2 text-xs">
              {settlements.map((s, i) => <div key={i} className="rounded-xl bg-indigo-500/10 border border-indigo-500/30 px-3 py-2 font-semibold text-indigo-300">{s}</div>)}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default function BusinessToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'invoice-generator': return <CommercialDocBuilder docType="INVOICE" />;
    case 'quotation-maker': return <CommercialDocBuilder docType="QUOTATION" />;
    case 'receipt-generator': return <CommercialDocBuilder docType="RECEIPT" />;
    case 'expense-manager': return <ExpenseManager />;
    case 'gst-vat-calc': return <GstVatCalc />;
    case 'profit-margin': return <ProfitMarginCalc />;
    case 'inventory-manager': return <InventoryManager />;
    case 'mini-crm': return <MiniCrm />;
    case 'salary-ctc': return <SalaryCtcCalc />;
    case 'trip-splitter': return <TripSplitter />;
    default: return <CommercialDocBuilder docType="INVOICE" />;
  }
}
