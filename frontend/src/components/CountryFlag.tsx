export default function CountryFlag({ code }: { code?: string | null }) {
  if (!code) return <span>🏴</span>;
  const cc = code.toUpperCase();
  if (cc.length !== 2) return <span>🏴</span>;
  // convert country code to regional indicator symbols
  const emoji = String.fromCodePoint(
    ...cc.split('').map((c) => 0x1f1a5 + c.charCodeAt(0))
  );
  return <span>{emoji}</span>;
}
