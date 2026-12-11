import React, { useRef, useState } from 'react';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import JSZip from 'jszip';
import QRCode from 'qrcode';
import { Dropzone } from '../../components/Dropzone';
import { CopyButton, Panel, PrimaryButton } from '../../components/UiPrimitives';
import { canvasToBlob, downloadBlob, downloadText, loadImageFromFile, loadImageFromUrl } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';

/* 1. Resume / CV Builder (Live Split Preview!) */
const ResumeBuilder: React.FC = () => {
  const [name, setName] = useState('Harsh Sharma');
  const [role, setRole] = useState('Full-Stack Product Engineer');
  const [contact, setContact] = useState('harsh@example.com  •  +91 98765 43210  •  github.com/harsh');
  const [summary, setSummary] = useState('Product-focused engineer building fast, privacy-first web applications and developer tools.');
  const [exp, setExp] = useState('Senior Software Engineer — Velocity Labs (2024–Present)\n• Built 100 client-side utilities serving daily workflows with zero latency.\n\nSoftware Developer — Studio Dev (2022–2024)\n• Designed responsive React & TypeScript interfaces.');
  const [edu, setEdu] = useState('B.Tech in Computer Science — University Institute (2018–2022)');
  const [skills, setSkills] = useState('React, TypeScript, Tailwind CSS, Node.js, Python, SQL, PDF-Lib');

  const exportPdf = async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const reg = await doc.embedFont(StandardFonts.Helvetica);
    const m = 48, maxW = 595.28 - m * 2;
    let y = 785;

    const drawWrapped = (txt: string, size: number, font = reg, color = rgb(0.15, 0.18, 0.24)) => {
      for (const raw of txt.split('\n')) {
        if (!raw.trim()) { y -= 8; continue; }
        let line = '';
        for (const w of raw.split(' ')) {
          const t = line ? `${line} ${w}` : w;
          if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
          else { page.drawText(line, { x: m, y, size, font, color }); y -= size * 1.45; line = w; }
        }
        if (line) { page.drawText(line, { x: m, y, size, font, color }); y -= size * 1.45; }
      }
    };

    page.drawText(name, { x: m, y, size: 22, font: bold, color: rgb(0.1, 0.12, 0.2) }); y -= 22;
    page.drawText(role, { x: m, y, size: 12, font: bold, color: rgb(0.15, 0.39, 0.92) }); y -= 16;
    page.drawText(contact, { x: m, y, size: 9, font: reg, color: rgb(0.4, 0.45, 0.52) }); y -= 24;

    const section = (title: string, body: string) => {
      page.drawText(title.toUpperCase(), { x: m, y, size: 10, font: bold, color: rgb(0.15, 0.39, 0.92) });
      page.drawLine({ start: { x: m, y: y - 4 }, end: { x: 595.28 - m, y: y - 4 }, thickness: 0.7, color: rgb(0.85, 0.87, 0.92) });
      y -= 18;
      drawWrapped(body, 10);
      y -= 10;
    };

    section('Summary', summary);
    section('Experience', exp);
    section('Education', edu);
    section('Skills', skills);
    downloadBlob(pdfBytesToBlob(await doc.save()), `${name.toLowerCase().replace(/\s+/g, '-')}-resume.pdf`);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2 items-start">
      <Panel title="Resume Details" right={<PrimaryButton onClick={exportPdf}>Export PDF</PrimaryButton>}>
        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <label>Full Name<input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full px-3 py-2" /></label>
          <label>Headline / Role<input value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 w-full px-3 py-2" /></label>
          <label className="sm:col-span-2">Contact Line<input value={contact} onChange={(e) => setContact(e.target.value)} className="mt-1 w-full px-3 py-2" /></label>
          <label className="sm:col-span-2">Summary<textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} className="mt-1 w-full p-2.5" /></label>
          <label className="sm:col-span-2">Experience<textarea rows={5} value={exp} onChange={(e) => setExp(e.target.value)} className="mt-1 w-full p-2.5" /></label>
          <label>Education<textarea rows={2} value={edu} onChange={(e) => setEdu(e.target.value)} className="mt-1 w-full p-2.5" /></label>
          <label>Skills<textarea rows={2} value={skills} onChange={(e) => setSkills(e.target.value)} className="mt-1 w-full p-2.5" /></label>
        </div>
      </Panel>

      <Panel title="Live A4 Preview">
        <div className="rounded-xl border border-zinc-300 bg-white p-6 text-zinc-900 shadow-sm space-y-4 text-xs">
          <div>
            <div className="text-xl font-black tracking-tight">{name}</div>
            <div className="font-bold text-blue-600">{role}</div>
            <div className="mt-0.5 text-[11px] text-zinc-500">{contact}</div>
          </div>
          <div>
            <div className="border-b border-zinc-200 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-600">Summary</div>
            <p className="mt-1.5 leading-relaxed text-zinc-700">{summary}</p>
          </div>
          <div>
            <div className="border-b border-zinc-200 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-600">Experience</div>
            <pre className="mt-1.5 whitespace-pre-wrap font-sans leading-relaxed text-zinc-700">{exp}</pre>
          </div>
          <div>
            <div className="border-b border-zinc-200 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-600">Education</div>
            <p className="mt-1.5 text-zinc-700">{edu}</p>
          </div>
          <div>
            <div className="border-b border-zinc-200 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-600">Skills</div>
            <p className="mt-1.5 font-medium text-zinc-700">{skills}</p>
          </div>
        </div>
      </Panel>
    </div>
  );
};

/* 2. Business Card Maker */
const BusinessCardMaker: React.FC = () => {
  const [name, setName] = useState('Harsh Sharma');
  const [title, setTitle] = useState('Founder & Product Designer');
  const [company, setCompany] = useState('VELOCITY LABS');
  const [email, setEmail] = useState('hello@velocity.local');
  const [phone, setPhone] = useState('+1 555 234 5678');
  const [accent, setAccent] = useState('#2563eb');

  const exportCard = async () => {
    const c = document.createElement('canvas'); c.width = 1050; c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, 1050, 600);
    ctx.fillStyle = accent; ctx.fillRect(0, 0, 26, 600);
    ctx.fillStyle = accent; ctx.font = 'bold 22px sans-serif'; ctx.fillText(company, 76, 96);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 52px sans-serif'; ctx.fillText(name, 76, 265);
    ctx.fillStyle = '#94a3b8'; ctx.font = '28px sans-serif'; ctx.fillText(title, 76, 315);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '24px monospace';
    ctx.fillText(email, 76, 475); ctx.fillText(phone, 76, 515);
    downloadBlob(await canvasToBlob(c, 'image/png'), `${name.toLowerCase().replace(/\s+/g, '-')}-card.png`);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Card Info" right={<PrimaryButton onClick={exportCard}>Download 1050×600 PNG</PrimaryButton>}>
        <div className="space-y-2.5 text-xs">
          <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" className="w-full px-3 py-2" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="w-full px-3 py-2" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Job Title" className="w-full px-3 py-2" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full px-3 py-2" />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="w-full px-3 py-2" />
          <label className="flex items-center gap-2">Accent <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 w-10 rounded" /></label>
        </div>
      </Panel>
      <Panel title="Live Card Preview">
        <div className="flex items-center justify-center rounded-xl bg-zinc-950 p-6">
          <div className="w-full max-w-md aspect-[7/4] rounded-xl bg-slate-900 border border-slate-800 p-6 flex flex-col justify-between relative overflow-hidden">
            <div className="absolute left-0 top-0 bottom-0 w-2.5" style={{ background: accent }} />
            <div className="pl-3 text-xs font-bold tracking-widest" style={{ color: accent }}>{company}</div>
            <div className="pl-3">
              <div className="text-2xl font-black text-white">{name}</div>
              <div className="text-xs text-slate-400">{title}</div>
            </div>
            <div className="pl-3 font-mono text-[11px] text-slate-300"><div>{email}</div><div>{phone}</div></div>
          </div>
        </div>
      </Panel>
    </div>
  );
};

/* 3. ID Card & Badge Maker (With Live Badge Preview) */
const IdCardMaker: React.FC = () => {
  const [org, setOrg] = useState('VELOCITY TECH');
  const [name, setName] = useState('Alex Rivera');
  const [role, setRole] = useState('Engineering Lead');
  const [idNo, setIdNo] = useState('EMP-2026-042');
  const [photo, setPhoto] = useState('');

  const exportBadge = async () => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 940;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 600, 940);
    ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, 600, 170);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(org, 300, 98);
    if (photo) {
      const im = await loadImageFromUrl(photo);
      ctx.save(); ctx.beginPath(); ctx.arc(300, 310, 115, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(im, 185, 195, 230, 230); ctx.restore();
    } else {
      ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.arc(300, 310, 115, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 42px sans-serif'; ctx.fillText(name, 300, 495);
    ctx.fillStyle = '#2563eb'; ctx.font = 'bold 26px sans-serif'; ctx.fillText(role, 300, 540);
    ctx.fillStyle = '#64748b'; ctx.font = 'bold 24px monospace'; ctx.fillText(`ID: ${idNo}`, 300, 595);
    const qrUrl = await QRCode.toDataURL(`${org}|${idNo}|${name}`, { width: 180 });
    const qrImg = await loadImageFromUrl(qrUrl);
    ctx.drawImage(qrImg, 210, 660, 180, 180);
    downloadBlob(await canvasToBlob(c, 'image/png'), `${idNo.toLowerCase()}-badge.png`);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <div className="space-y-4">
        <Dropzone compact accept="image/*" onFiles={(fs) => setPhoto(URL.createObjectURL(fs[0]))} title="Drop ID photo (optional)" />
        <Panel title="Badge Details" right={<PrimaryButton onClick={exportBadge}>Download PNG</PrimaryButton>}>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Organization" className="px-3 py-2" />
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" className="px-3 py-2" />
            <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role / Dept" className="px-3 py-2" />
            <input value={idNo} onChange={(e) => setIdNo(e.target.value)} placeholder="ID Number" className="px-3 py-2" />
          </div>
        </Panel>
      </div>
      <Panel title="Live Badge Preview">
        <div className="mx-auto w-56 overflow-hidden rounded-2xl border border-zinc-300 bg-white text-center text-zinc-900 shadow-md">
          <div className="bg-blue-600 py-4 text-xs font-black tracking-wider text-white">{org}</div>
          <div className="p-4 flex flex-col items-center">
            {photo ? (
              <img src={photo} alt="ID" className="h-20 w-20 rounded-full object-cover border-2 border-blue-600" />
            ) : (
              <div className="h-20 w-20 rounded-full bg-zinc-200 flex items-center justify-center text-[10px] font-bold text-zinc-500">PHOTO</div>
            )}
            <div className="mt-3 text-base font-black">{name}</div>
            <div className="text-xs font-bold text-blue-600">{role}</div>
            <div className="mt-1 font-mono text-[10px] text-zinc-500">ID: {idNo}</div>
            <div className="mt-3 h-12 w-12 rounded border border-zinc-300 bg-zinc-100 flex items-center justify-center font-mono text-[8px] text-zinc-400">QR</div>
          </div>
        </div>
      </Panel>
    </div>
  );
};

/* 4. YouTube Thumbnail Maker (Live 16:9 Preview!) */
const YtThumbnailMaker: React.FC = () => {
  const [bgFile, setBgFile] = useState<File | null>(null);
  const [bgUrl, setBgUrl] = useState('');
  const [title, setTitle] = useState('100 LOCAL TOOLS');
  const [badge, setBadge] = useState('NO SIGN-UP');
  const [c1, setC1] = useState('#2563eb');
  const [c2, setC2] = useState('#ec4899');

  const exportThumb = async () => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const ctx = c.getContext('2d')!;
    if (bgFile) {
      const img = await loadImageFromFile(bgFile);
      ctx.drawImage(img, 0, 0, 1280, 720);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)'; ctx.fillRect(0, 0, 1280, 720);
    } else {
      const gr = ctx.createLinearGradient(0, 0, 1280, 720);
      gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, 1280, 720);
    }
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 16; ctx.strokeRect(8, 8, 1264, 704);
    if (badge) {
      ctx.fillStyle = '#facc15'; ctx.fillRect(72, 160, badge.length * 26 + 40, 62);
      ctx.fillStyle = '#0f172a'; ctx.font = 'bold 34px sans-serif'; ctx.fillText(badge, 92, 204);
    }
    ctx.fillStyle = '#ffffff'; ctx.font = '900 108px sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 24;
    ctx.fillText(title, 72, 370, 1136);
    downloadBlob(await canvasToBlob(c, 'image/png'), 'youtube-thumbnail-1280x720.png');
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <div className="space-y-4">
        <Dropzone compact accept="image/*" onFiles={(fs) => { setBgFile(fs[0]); setBgUrl(URL.createObjectURL(fs[0])); }} title="Drop background photo (optional)" />
        <Panel title="1280×720 Settings" right={<PrimaryButton onClick={exportThumb}>Export 1280×720 PNG</PrimaryButton>}>
          <div className="grid gap-3 text-xs">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Main Title" className="px-3 py-2" />
            <input value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="Top Pill Badge" className="px-3 py-2" />
            <div className="flex gap-3 items-center">
              <span>Gradient:</span>
              <input type="color" value={c1} onChange={(e) => setC1(e.target.value)} className="h-8 w-12 rounded" />
              <input type="color" value={c2} onChange={(e) => setC2(e.target.value)} className="h-8 w-12 rounded" />
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Live 16:9 Preview">
        <div
          className="relative aspect-video w-full overflow-hidden rounded-xl border-4 border-yellow-400 p-6 flex flex-col justify-center"
          style={bgUrl ? { backgroundImage: `linear-gradient(rgba(15,23,42,.45),rgba(15,23,42,.45)), url(${bgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: `linear-gradient(135deg, ${c1}, ${c2})` }}
        >
          {badge && <span className="mb-2 w-fit bg-yellow-400 px-2.5 py-0.5 text-xs font-black text-zinc-950">{badge}</span>}
          <div className="text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow">{title}</div>
        </div>
      </Panel>
    </div>
  );
};

/* 5. Poster & Flyer Maker (Live Preview) */
const PosterMaker: React.FC = () => {
  const [headline, setHeadline] = useState('TECH HACKATHON 2026');
  const [sub, setSub] = useState('Build Local-First Apps in 24 Hours');
  const [details, setDetails] = useState('Dec 20 • Main Auditorium • Free Entry');
  const [accent, setAccent] = useState('#ec4899');

  const exportPoster = async () => {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
    const ctx = c.getContext('2d')!;
    const gr = ctx.createLinearGradient(0, 0, 1080, 1350);
    gr.addColorStop(0, '#0f172a'); gr.addColorStop(1, accent);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 1080, 1350);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.font = '900 84px sans-serif'; ctx.fillText(headline, 540, 480, 960);
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 38px sans-serif'; ctx.fillText(sub, 540, 580, 920);
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(140, 980, 800, 110);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 32px sans-serif'; ctx.fillText(details, 540, 1046, 760);
    downloadBlob(await canvasToBlob(c, 'image/png'), 'velocity-poster.png');
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <Panel title="Poster Controls (1080×1350)" right={<PrimaryButton onClick={exportPoster}>Export PNG</PrimaryButton>}>
        <div className="grid gap-3 text-xs">
          <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Headline" className="px-3 py-2" />
          <input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Subtitle" className="px-3 py-2" />
          <input value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Date / Venue / CTA" className="px-3 py-2" />
          <label className="flex items-center gap-2">Theme Color <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 w-12 rounded" /></label>
        </div>
      </Panel>
      <Panel title="Live Flyer Preview">
        <div
          className="mx-auto aspect-[4/5] max-w-xs rounded-xl p-6 flex flex-col justify-between text-center text-white shadow-lg"
          style={{ background: `linear-gradient(160deg, #0f172a, ${accent})` }}
        >
          <div className="my-auto space-y-2">
            <div className="text-2xl font-black leading-tight">{headline}</div>
            <div className="text-xs font-semibold text-white/80">{sub}</div>
          </div>
          <div className="rounded-lg bg-white/15 px-3 py-2 text-xs font-bold">{details}</div>
        </div>
      </Panel>
    </div>
  );
};

/* 6. Bulk Certificate Generator (Live First-Person Preview) */
const BulkCertificateMaker: React.FC = () => {
  const [title, setTitle] = useState('CERTIFICATE OF ACHIEVEMENT');
  const [subtitle, setSubtitle] = useState('Presented with pride for completing the Velocity Workshop');
  const [names, setNames] = useState('Aarav Mehta\nPriya Sharma\nAlex Rivera');
  const [bgFile, setBgFile] = useState<File | null>(null);
  const [bgUrl, setBgUrl] = useState('');

  const list = names.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);

  const exportZip = async () => {
    if (!list.length) return;
    const bgImg = bgFile ? await loadImageFromFile(bgFile) : null;
    const zip = new JSZip();

    for (const person of list) {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1131;
      const ctx = c.getContext('2d')!;
      if (bgImg) ctx.drawImage(bgImg, 0, 0, 1600, 1131);
      else {
        ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, 1600, 1131);
        ctx.strokeStyle = '#b45309'; ctx.lineWidth = 18; ctx.strokeRect(36, 36, 1528, 1059);
        ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 4; ctx.strokeRect(58, 58, 1484, 1015);
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1e293b'; ctx.font = 'bold 54px serif'; ctx.fillText(title, 800, 290);
      ctx.fillStyle = '#2563eb'; ctx.font = 'italic bold 86px serif'; ctx.fillText(person, 800, 560);
      ctx.fillStyle = '#475569'; ctx.font = '32px sans-serif'; ctx.fillText(subtitle, 800, 680, 1200);
      zip.file(`${person.toLowerCase().replace(/\s+/g, '-')}-certificate.png`, await canvasToBlob(c, 'image/png'));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `certificates-${list.length}.zip`);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <div className="space-y-4">
        <Dropzone compact accept="image/*" onFiles={(fs) => { setBgFile(fs[0]); setBgUrl(URL.createObjectURL(fs[0])); }} title="Drop custom certificate background (optional)" />
        <Panel title={`Template & Names (${list.length} recipients)`} right={<PrimaryButton disabled={!list.length} onClick={exportZip}>Generate ZIP ({list.length})</PrimaryButton>}>
          <div className="space-y-3 text-xs">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-3 py-2" />
            <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="w-full px-3 py-2" />
            <label className="block">Names (1 per line)<textarea rows={5} value={names} onChange={(e) => setNames(e.target.value)} className="mt-1 w-full p-3 font-mono" /></label>
          </div>
        </Panel>
      </div>
      <Panel title={`Live Preview: ${list[0] || 'Recipient Name'}`}>
        <div
          className="aspect-[1.414/1] w-full rounded-xl border-4 border-amber-700 bg-[#fffdf7] p-6 text-center text-zinc-900 flex flex-col items-center justify-center shadow-sm"
          style={bgUrl ? { backgroundImage: `url(${bgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
        >
          <div className="font-serif text-sm sm:text-base font-bold tracking-wide">{title}</div>
          <div className="my-4 font-serif text-2xl sm:text-3xl font-black italic text-blue-600">{list[0] || 'Recipient Name'}</div>
          <div className="max-w-sm text-[11px] text-zinc-600">{subtitle}</div>
        </div>
      </Panel>
    </div>
  );
};

/* 7. Signature & Rubber Stamp Maker */
const SignatureStampMaker: React.FC = () => {
  const sigRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [stampText, setStampText] = useState('APPROVED');
  const [stampColor, setStampColor] = useState('#dc2626');

  const drawStamp = async () => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 400;
    const ctx = c.getContext('2d')!;
    ctx.strokeStyle = stampColor; ctx.fillStyle = stampColor;
    ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(200, 200, 170, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(200, 200, 152, 0, Math.PI * 2); ctx.stroke();
    ctx.save(); ctx.translate(200, 200); ctx.rotate(-0.2);
    ctx.font = '900 44px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(stampText.toUpperCase(), 0, 0, 280);
    ctx.restore();
    downloadBlob(await canvasToBlob(c, 'image/png'), `${stampText.toLowerCase()}-stamp.png`);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Draw Transparent Signature" right={
        <div className="flex gap-2">
          <button onClick={() => sigRef.current?.getContext('2d')?.clearRect(0, 0, 420, 180)} className="text-xs font-bold text-rose-500">Clear</button>
          <PrimaryButton onClick={async () => downloadBlob(await canvasToBlob(sigRef.current!, 'image/png'), 'signature.png')}>Save PNG</PrimaryButton>
        </div>
      }>
        <canvas
          ref={sigRef} width={420} height={180}
          onPointerDown={(e) => { drawing.current = true; const r = e.currentTarget.getBoundingClientRect(), ctx = e.currentTarget.getContext('2d')!; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(((e.clientX - r.left) / r.width) * 420, ((e.clientY - r.top) / r.height) * 180); }}
          onPointerMove={(e) => { if (!drawing.current) return; const r = e.currentTarget.getBoundingClientRect(), ctx = e.currentTarget.getContext('2d')!; ctx.lineTo(((e.clientX - r.left) / r.width) * 420, ((e.clientY - r.top) / r.height) * 180); ctx.stroke(); }}
          onPointerUp={() => { drawing.current = false; }}
          className="w-full cursor-crosshair rounded-xl border border-zinc-300 bg-white touch-none"
        />
      </Panel>
      <Panel title="Circular Rubber Stamp" right={<PrimaryButton onClick={drawStamp}>Save PNG</PrimaryButton>}>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex-1 space-y-2.5">
            <input value={stampText} onChange={(e) => setStampText(e.target.value)} className="w-full px-3 py-2" />
            <label className="flex items-center gap-2">Ink Color <input type="color" value={stampColor} onChange={(e) => setStampColor(e.target.value)} className="h-8 w-10 rounded" /></label>
          </div>
          <div className="flex h-28 w-28 items-center justify-center rounded-full border-4 font-black text-xs -rotate-12" style={{ borderColor: stampColor, color: stampColor }}>
            {stampText.toUpperCase()}
          </div>
        </div>
      </Panel>
    </div>
  );
};

/* 8. Print-Ready A4 Photo Sheet */
const PrintA4Sheet: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [cols, setCols] = useState(2);
  const [rows, setRows] = useState(4);

  const generate = async () => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    const pngBytes = await (await canvasToBlob(c, 'image/png')).arrayBuffer();
    const doc = await PDFDocument.create();
    const pg = doc.addPage([595.28, 841.89]);
    const emb = await doc.embedPng(pngBytes);
    const margin = 36, gap = 16;
    const cellW = (595.28 - margin * 2 - gap * (cols - 1)) / cols;
    const cellH = (841.89 - margin * 2 - gap * (rows - 1)) / rows;
    const s = Math.min(cellW / emb.width, cellH / emb.height);
    const dw = emb.width * s, dh = emb.height * s;
    for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
      const x = margin + col * (cellW + gap) + (cellW - dw) / 2;
      const y = 841.89 - margin - (r + 1) * cellH - r * gap + (cellH - dh) / 2;
      pg.drawImage(emb, { x, y, width: dw, height: dh });
    }
    downloadBlob(pdfBytesToBlob(await doc.save()), 'print-sheet-a4.pdf');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={(fs) => setFile(fs[0])} title="Drop any photo, card, or badge to tile onto a printable A4 PDF" />
      <Panel title="A4 Grid Layout">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label>Columns: <input type="number" min={1} max={6} value={cols} onChange={(e) => setCols(Number(e.target.value))} className="ml-1 w-16 px-2 py-1" /></label>
          <label>Rows: <input type="number" min={1} max={8} value={rows} onChange={(e) => setRows(Number(e.target.value))} className="ml-1 w-16 px-2 py-1" /></label>
          <PrimaryButton disabled={!file} onClick={generate} className="ml-auto">Generate A4 PDF ({cols * rows} copies)</PrimaryButton>
        </div>
      </Panel>
    </div>
  );
};

/* 9. Email Signature Builder */
const EmailSignatureBuilder: React.FC = () => {
  const [name, setName] = useState('Harsh Sharma');
  const [role, setRole] = useState('Product Designer • Velocity');
  const [email, setEmail] = useState('harsh@velocity.local');
  const [phone, setPhone] = useState('+1 555 234 5678');
  const [color, setColor] = useState('#2563eb');
  const html = `<table cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;border-left:4px solid ${color};padding-left:12px;"><tr><td><strong style="font-size:15px;color:#0f172a;">${name}</strong><br><span style="font-size:12px;color:#64748b;">${role}</span><br><span style="font-size:12px;color:#334155;">${email} | ${phone}</span></td></tr></table>`;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Signature Details" right={<CopyButton text={html} label="Copy HTML" />}>
        <div className="space-y-2.5 text-xs">
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2" />
          <input value={role} onChange={(e) => setRole(e.target.value)} className="w-full px-3 py-2" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2" />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2" />
          <label className="flex items-center gap-2">Accent <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 rounded" /></label>
        </div>
      </Panel>
      <Panel title="Live Preview"><div className="rounded-xl bg-white p-6" dangerouslySetInnerHTML={{ __html: html }} /></Panel>
    </div>
  );
};

/* 10. Citation Generator */
const CitationGenerator: React.FC = () => {
  const [author, setAuthor] = useState('Sharma, H.');
  const [year, setYear] = useState('2026');
  const [title, setTitle] = useState('Local-First Productivity Toolkits');
  const [source, setSource] = useState('Velocity Press');
  const [url, setUrl] = useState('https://velocity.local');

  const apa = `${author} (${year}). ${title}. ${source}. ${url}`;
  const mla = `${author} "${title}." ${source}, ${year}, ${url}.`;
  const ieee = `${author}, "${title}," ${source}, ${year}. [Online]. Available: ${url}`;

  return (
    <div className="space-y-4">
      <Panel title="Source Metadata">
        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author(s)" className="px-3 py-2" />
          <input value={year} onChange={(e) => setYear(e.target.value)} placeholder="Year" className="px-3 py-2" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="px-3 py-2" />
          <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Publisher / Site" className="px-3 py-2" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL" className="sm:col-span-2 px-3 py-2" />
        </div>
      </Panel>
      {[['APA 7th', apa], ['MLA 9th', mla], ['IEEE', ieee]].map(([style, res]) => (
        <Panel key={style} title={style} right={<CopyButton text={res} />}><p className="text-xs font-mono">{res}</p></Panel>
      ))}
    </div>
  );
};

/* 11. Color Palette & Contrast */
const ColorContrastTool: React.FC = () => {
  const [fg, setFg] = useState('#ffffff');
  const [bg, setBg] = useState('#2563eb');
  const lum = (h: string) => {
    const n = parseInt(h.replace('#', ''), 16) || 0;
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Pick Colors">
        <div className="flex gap-6 text-xs mb-4">
          <label className="flex items-center gap-2">Text <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} className="h-9 w-12 rounded" /> <code>{fg}</code></label>
          <label className="flex items-center gap-2">Bg <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-9 w-12 rounded" /> <code>{bg}</code></label>
        </div>
        <div className="rounded-xl p-6 text-center font-bold" style={{ color: fg, background: bg }}>Sample Text ({ratio.toFixed(2)}:1)</div>
      </Panel>
      <Panel title="WCAG Readability">
        <div className="grid grid-cols-2 gap-2 text-xs">
          {[['AA Normal (4.5:1)', ratio >= 4.5], ['AAA Normal (7:1)', ratio >= 7], ['AA Large (3:1)', ratio >= 3], ['AAA Large (4.5:1)', ratio >= 4.5]].map(([l, ok]) => (
            <div key={String(l)} className={`rounded-xl p-3 font-bold ${ok ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}`}>{ok ? 'PASS' : 'FAIL'} — {l}</div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 12. SVG Backdrop */
const SvgBackdropMaker: React.FC = () => {
  const [color, setColor] = useState('#2563eb');
  const [amp, setAmp] = useState(40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 220"><path fill="${color}" d="M0,120 Q300,${120 - amp} 600,120 T1200,120 L1200,220 L0,220 Z"/></svg>`;
  return (
    <div className="space-y-4">
      <Panel title="Wave & Backdrop Controls" right={<div className="flex gap-2"><CopyButton text={svg} label="Copy SVG" /><PrimaryButton onClick={() => downloadText(svg, 'wave-backdrop.svg', 'image/svg+xml')}>Download SVG</PrimaryButton></div>}>
        <div className="flex items-center gap-5 text-xs">
          <label className="flex items-center gap-2">Color <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 rounded" /></label>
          <label>Wave Height: {amp} <input type="range" min={10} max={90} value={amp} onChange={(e) => setAmp(Number(e.target.value))} className="ml-2 align-middle" /></label>
        </div>
      </Panel>
      <div className="overflow-hidden rounded-xl border border-[var(--border-app)] bg-zinc-950" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
};

export default function CreatorToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'resume-builder': return <ResumeBuilder />;
    case 'business-card': return <BusinessCardMaker />;
    case 'id-card-maker': return <IdCardMaker />;
    case 'yt-thumbnail': return <YtThumbnailMaker />;
    case 'poster-maker': return <PosterMaker />;
    case 'certificate-maker': return <BulkCertificateMaker />;
    case 'signature-pad': return <SignatureStampMaker />;
    case 'print-sheet': return <PrintA4Sheet />;
    case 'email-signature': return <EmailSignatureBuilder />;
    case 'citation-maker': return <CitationGenerator />;
    case 'color-contrast': return <ColorContrastTool />;
    case 'svg-backdrop': return <SvgBackdropMaker />;
    default: return <ResumeBuilder />;
  }
}
