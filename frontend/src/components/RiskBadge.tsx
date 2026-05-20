export default function RiskBadge({ level }: { level?: string | null }) {
  const l = (level || 'low').toLowerCase();
  const palette: Record<string, string> = {
    critical: 'bg-rose-500/15 text-rose-300 border border-rose-500/40 shadow-[0_0_18px_-6px_rgba(244,63,94,0.6)]',
    high:     'bg-red-500/10 text-red-300 border border-red-500/35',
    medium:   'bg-amber-500/10 text-amber-300 border border-amber-500/35',
    low:      'bg-emerald-500/10 text-emerald-300 border border-emerald-500/35'
  };
  const dotColor: Record<string, string> = {
    critical: 'bg-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.9)]',
    high:     'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.7)]',
    medium:   'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]',
    low:      'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${palette[l] || palette.low}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor[l] || dotColor.low}`} />
      {l.toUpperCase()}
    </span>
  );
}
