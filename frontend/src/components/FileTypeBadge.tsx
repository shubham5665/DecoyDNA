const MAP: Record<string, string> = {
  PDF: 'bg-red-500/10 text-red-300 border-red-500/30',
  XLSX: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  DOCX: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  ENV: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  HTML: 'bg-purple-500/10 text-purple-300 border-purple-500/30'
};

export default function FileTypeBadge({ type }: { type: string }) {
  const t = (type || '').toUpperCase();
  const cls = MAP[t] || 'bg-gray-500/10 text-gray-300 border-gray-500/30';
  return <span className={`badge border ${cls}`}>{t}</span>;
}
