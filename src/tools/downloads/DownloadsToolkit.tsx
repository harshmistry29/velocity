import React, { useMemo, useState } from 'react';
import { Clock, Download, Film, Link2, ListMusic, Music, Subtitles, Terminal } from 'lucide-react';
import { CopyButton, Panel, PrimaryButton } from '../../components/UiPrimitives';

interface PreviewSpec {
  title: string;
  subtitle: string;
  inputLabel: string;
  placeholder: string;
  defaultInput: string;
  presets: string[];
  icon: React.ComponentType<{ className?: string }>;
  buildCommand: (input: string, preset: string) => string;
}

const PREVIEW_BY_TOOL: Record<string, PreviewSpec> = {
  'yt-mp3': {
    title: 'YouTube to MP3 Extractor (yt-dlp Companion)',
    subtitle: 'Planned: Extract 128–320 kbps MP3, M4A, or OPUS audio with embedded cover art & ID3 metadata.',
    inputLabel: 'YouTube Video URL',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    presets: ['320 kbps MP3', '192 kbps MP3', 'Best M4A', 'OPUS Lossy'],
    icon: Music,
    buildCommand: (url, preset) => {
      const fmt = preset.includes('M4A') ? 'm4a' : preset.includes('OPUS') ? 'opus' : 'mp3';
      const q = preset.startsWith('320') ? '--audio-quality 0' : '--audio-quality 2';
      return `yt-dlp -x --audio-format ${fmt} ${q} --embed-thumbnail --add-metadata -o "%(title)s.%(ext)s" "${url}"`;
    },
  },
  'yt-mp4': {
    title: 'YouTube to MP4 Downloader (yt-dlp Companion)',
    subtitle: 'Planned: Merge best H.264/VP9 video + AAC audio into MP4 with resolution & chapter controls.',
    inputLabel: 'YouTube Video URL',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    presets: ['1080p MP4', '4K / Best MP4', '720p Fast', '480p Lite'],
    icon: Film,
    buildCommand: (url, preset) => {
      const height = preset.startsWith('4K') ? 2160 : preset.startsWith('720') ? 720 : preset.startsWith('480') ? 480 : 1080;
      return `yt-dlp -f "bv*[height<=${height}]+ba/b[height<=${height}]" --merge-output-format mp4 --embed-chapters -o "%(title)s.%(ext)s" "${url}"`;
    },
  },
  'mp4-to-mp3': {
    title: 'MP4 / Video to MP3 Converter (ffmpeg.wasm)',
    subtitle: 'Planned: Zero-upload offline FFmpeg extraction from MP4, MOV, MKV & WebM to MP3/WAV/M4A.',
    inputLabel: 'Local Video Filename',
    placeholder: 'lecture-recording.mp4',
    defaultInput: 'lecture-recording.mp4',
    presets: ['320k MP3', '192k MP3', 'VBR 128k MP3', 'Lossless WAV'],
    icon: Music,
    buildCommand: (name, preset) => {
      const safe = name || 'input.mp4';
      const out = safe.replace(/\.[^.]+$/, '') || 'audio';
      if (preset.includes('WAV')) return `ffmpeg -i "${safe}" -vn -acodec pcm_s16le "${out}.wav"`;
      const br = preset.startsWith('320') ? '320k' : preset.startsWith('192') ? '192k' : '128k';
      return `ffmpeg -i "${safe}" -vn -codec:a libmp3lame -b:a ${br} "${out}.mp3"`;
    },
  },
  'social-video-dl': {
    title: 'Instagram Reels, X & Shorts Downloader',
    subtitle: 'Planned: Clean public video clip downloads from X/Twitter, Instagram Reels, Reddit & Shorts via yt-dlp.',
    inputLabel: 'Post / Reel / Clip URL',
    placeholder: 'https://x.com/... or https://www.instagram.com/reel/...',
    defaultInput: 'https://www.instagram.com/reel/example/',
    presets: ['Best MP4 (H.264)', 'Audio Only MP3'],
    icon: Download,
    buildCommand: (url, preset) =>
      preset.includes('Audio')
        ? `yt-dlp -x --audio-format mp3 -o "%(uploader)s-%(id)s.%(ext)s" "${url}"`
        : `yt-dlp -f "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]" --merge-output-format mp4 -o "%(uploader)s-%(id)s.%(ext)s" "${url}"`,
  },
  'yt-playlist-dl': {
    title: 'Playlist & Channel Batch Downloader',
    subtitle: 'Planned: Queue full YouTube playlists, courses & mixes into auto-numbered folders with archive skip-list.',
    inputLabel: 'Playlist URL',
    placeholder: 'https://www.youtube.com/playlist?list=...',
    defaultInput: 'https://www.youtube.com/playlist?list=PLexample',
    presets: ['MP3 Album Pack', '1080p Course MP4', '720p Course MP4'],
    icon: ListMusic,
    buildCommand: (url, preset) =>
      preset.includes('MP3')
        ? `yt-dlp -x --audio-format mp3 --yes-playlist --download-archive archive.txt -o "%(playlist_index)02d - %(title)s.%(ext)s" "${url}"`
        : `yt-dlp -f "bv*[height<=${preset.startsWith('720') ? 720 : 1080}]+ba/b" --merge-output-format mp4 --yes-playlist -o "%(playlist_index)02d - %(title)s.%(ext)s" "${url}"`,
  },
  'yt-transcript': {
    title: 'YouTube Transcript & Subtitle Grabber',
    subtitle: 'Planned: Fetch clean .SRT, .VTT, or timestamp-free plain text notes ready for Notes & Markdown -> PDF.',
    inputLabel: 'YouTube Video URL',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    presets: ['Clean .SRT', 'Plain Text Study Notes', '.VTT Raw'],
    icon: Subtitles,
    buildCommand: (url, preset) => {
      const subFmt = preset.includes('VTT') ? 'vtt' : 'srt';
      return `yt-dlp --write-subs --write-auto-subs --sub-lang "en.*" --sub-format ${subFmt} --skip-download -o "%(title)s" "${url}"`;
    },
  },
  'link-thumb-grab': {
    title: 'Thumbnail, Chapters & Link Preview Grabber',
    subtitle: 'Planned: Download max-res thumbnails (1280x720+), video timestamps & OpenGraph cards from any video link.',
    inputLabel: 'Video or Page URL',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    presets: ['4K/MaxRes Thumbnail', 'Chapters + JSON Info'],
    icon: Link2,
    buildCommand: (url, preset) =>
      preset.includes('Chapters')
        ? `yt-dlp --dump-json --skip-download "${url}" > metadata.json`
        : `yt-dlp --write-thumbnail --convert-thumbnails png --skip-download -o "%(title)s" "${url}"`,
  },
  'url-cleaner': {
    title: 'Link Unshortener & Tracking Stripper',
    subtitle: 'Planned: Instantly clean utm_*, si=, igsh, fbclid tracking parameters and expand short links safely.',
    inputLabel: 'Messy Share URL',
    placeholder: 'https://youtu.be/dQw4w9WgXcQ?si=trackingToken&utm_source=share',
    defaultInput: 'https://youtu.be/dQw4w9WgXcQ?si=tracking123&utm_source=share',
    presets: ['Strip All Trackers', 'Canonical Watch URL'],
    icon: Link2,
    buildCommand: (url) => {
      try {
        const u = new URL(url.trim());
        ['si', 'igsh', 'fbclid', 'gclid', 'ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) =>
          u.searchParams.delete(k)
        );
        return u.toString();
      } catch {
        return url;
      }
    },
  },
};

export default function DownloadsToolkit({ toolId }: { toolId: string }) {
  const spec = PREVIEW_BY_TOOL[toolId] || PREVIEW_BY_TOOL['yt-mp3'];
  const [input, setInput] = useState(spec.defaultInput);
  const [preset, setPreset] = useState(spec.presets[0]);

  const output = useMemo(() => spec.buildCommand(input.trim() || spec.defaultInput, preset), [input, preset, spec]);
  const Icon = spec.icon;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs">
        <Clock className="h-4 w-4 shrink-0 text-amber-500" />
        <div>
          <span className="font-black">Coming Soon Section Preview:</span> Browser CORS rules prevent sites from directly calling `yt-dlp` without a lightweight local helper agent or `ffmpeg.wasm` worker. Until that companion launches, you can preview presets and copy the exact command below.
        </div>
      </div>

      <Panel
        title={spec.title}
        right={
          <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-cyan-600 dark:text-cyan-300">
            <Icon className="h-3 w-3" /> Planned
          </span>
        }
      >
        <p style={{ color: 'var(--text-muted)' }} className="mb-4 text-xs">
          {spec.subtitle}
        </p>

        <div className="grid gap-3 md:grid-cols-[1.5fr_1fr] text-xs">
          <label className="block font-semibold">
            {spec.inputLabel}
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={spec.placeholder}
              className="mt-1.5 w-full px-3 py-2 font-mono text-xs"
            />
          </label>
          <label className="block font-semibold">
            Format / Preset
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-xs font-semibold"
            >
              {spec.presets.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PrimaryButton disabled title="Local companion / ffmpeg.wasm engine coming soon">
            Download / Convert (Coming Soon)
          </PrimaryButton>
          <CopyButton text={output} label={toolId === 'url-cleaner' ? 'Copy Clean URL' : 'Copy yt-dlp / FFmpeg Command'} />
        </div>
      </Panel>

      <Panel
        title={toolId === 'url-cleaner' ? 'Cleaned URL Preview' : 'Ready-to-Run Local Command'}
        right={<Terminal className="h-3.5 w-3.5 text-[var(--text-muted)]" />}
      >
        <pre
          style={{ backgroundColor: 'var(--bg-muted)' }}
          className="overflow-x-auto rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs select-all"
        >
          {output}
        </pre>
      </Panel>
    </div>
  );
}
