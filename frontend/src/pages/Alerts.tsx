import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download as DownloadIcon, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { getAlerts, getTokens, Alert } from '../lib/api';
import RiskBadge from '../components/RiskBadge';
import CountryFlag from '../components/CountryFlag';
import { format } from 'date-fns';

const RISK_LEVELS = ['', 'low', 'medium', 'high', 'critical'];

export default function Alerts() {
  const [tokenId, setTokenId] = useState('');
  const [riskLevel, setRiskLevel] = useState('');
  const [country, setCountry] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const params = useMemo(() => {
    const p: Record<string, string> = { limit: '100' };
    if (tokenId) p.tokenId = tokenId;
    if (riskLevel) p.riskLevel = riskLevel;
    if (country) p.country = country;
    if (dateFrom) p.dateFrom = dateFrom;
    if (dateTo) p.dateTo = dateTo;
    return p;
  }, [tokenId, riskLevel, country, dateFrom, dateTo]);

  const { data: alertsData, isLoading } = useQuery({
    queryKey: ['alerts', params],
    queryFn: () => getAlerts(params)
  });

  const { data: tokens } = useQuery({ queryKey: ['tokens'], queryFn: getTokens });

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearFilters = () => {
    setTokenId('');
    setRiskLevel('');
    setCountry('');
    setDateFrom('');
    setDateTo('');
  };

  const exportCSV = () => {
    const rows = alertsData?.alerts || [];
    const header = [
      'Sequence',
      'Triggered At',
      'IP',
      'Country',
      'City',
      'ISP',
      'VPN',
      'Proxy',
      'Hosting',
      'Browser',
      'OS',
      'Device',
      'Method',
      'Risk',
      'Token',
      'WebRTC Real IP'
    ];
    const lines = [header.join(',')];
    for (const a of rows) {
      const vals = [
        a.alertSequence,
        a.triggeredAt,
        a.ipAddress,
        a.country || '',
        a.city || '',
        a.isp || '',
        a.isVPN,
        a.isProxy,
        a.isHosting,
        a.browser || '',
        a.os || '',
        a.deviceType || '',
        a.beaconMethod || '',
        a.riskLevel,
        a.token?.name || '',
        a.webrtcRealIP || ''
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(vals.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `decoydna-alerts-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const copyIP = (ip: string) => {
    navigator.clipboard.writeText(ip);
    toast.success('IP copied');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gradient">Alerts</h1>
          <p className="text-sm text-gray-500 mt-1">Complete breach event log</p>
        </div>
        <button className="btn-primary" onClick={exportCSV}>
          <DownloadIcon size={16} /> Export CSV
        </button>
      </div>

      <div className="card grid grid-cols-1 md:grid-cols-6 gap-3">
        <select className="input-field" value={tokenId} onChange={(e) => setTokenId(e.target.value)}>
          <option value="">All tokens</option>
          {tokens?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select className="input-field" value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)}>
          {RISK_LEVELS.map((r) => (
            <option key={r} value={r}>
              {r ? r.toUpperCase() : 'Any risk'}
            </option>
          ))}
        </select>
        <input
          className="input-field"
          placeholder="Country"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
        />
        <input
          className="input-field"
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
        />
        <input
          className="input-field"
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
        />
        <button className="btn-ghost" onClick={clearFilters}>
          Clear filters
        </button>
      </div>

      <div className="card p-0 overflow-hidden">
        <table className="table-modern">
          <thead>
            <tr>
              <th>#</th>
              <th>Time</th>
              <th>IP</th>
              <th>Country</th>
              <th>Risk</th>
              <th>VPN</th>
              <th>Token</th>
              <th className="text-right" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8} className="text-center text-gray-500 py-10">
                  Loading...
                </td>
              </tr>
            )}
            {!isLoading && (!alertsData?.alerts || alertsData.alerts.length === 0) && (
              <tr>
                <td colSpan={8} className="text-center text-gray-500 py-12">
                  No alerts match your filters.
                </td>
              </tr>
            )}
            {alertsData?.alerts.map((a: Alert) => {
              const open = expanded.has(a.id);
              return (
                <>
                  <tr
                    key={a.id}
                    className="cursor-pointer"
                    onClick={() => toggle(a.id)}
                  >
                    <td className="text-gray-500 text-sm">#{a.alertSequence}</td>
                    <td className="text-gray-400 text-sm">
                      {format(new Date(a.triggeredAt), 'yyyy-MM-dd HH:mm:ss')}
                    </td>
                    <td>
                      <span className="font-mono text-sm inline-flex items-center gap-2">
                        {a.ipAddress}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            copyIP(a.ipAddress);
                          }}
                          className="text-gray-500 hover:text-cyan-300"
                        >
                          <Copy size={12} />
                        </button>
                      </span>
                    </td>
                    <td className="text-gray-300 text-sm">
                      <CountryFlag code={a.countryCode} /> {a.country || '—'}
                    </td>
                    <td>
                      <RiskBadge level={a.riskLevel} />
                    </td>
                    <td>
                      {a.isVPN || a.isProxy ? (
                        <span className="badge badge-red">VPN</span>
                      ) : (
                        <span className="text-gray-600 text-xs">—</span>
                      )}
                    </td>
                    <td className="text-gray-400 text-sm">{a.token?.name || '—'}</td>
                    <td className="text-right text-gray-500">
                      {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </td>
                  </tr>
                  {open && (
                    <tr style={{ background: 'rgba(2,6,23,0.5)' }}>
                      <td colSpan={8} className="px-6 py-4">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                          <div>
                            <h3 className="text-xs uppercase text-gray-500 mb-2">Network</h3>
                            <div className="text-sm text-gray-300 space-y-1">
                              <div>IP: <span className="font-mono">{a.ipAddress}</span></div>
                              <div>ISP: {a.isp || '—'}</div>
                              <div>Org: {a.org || '—'}</div>
                              <div>ASN: {a.asn || '—'}</div>
                              <div>rDNS: {a.reverseDns || '—'}</div>
                              <div>Country: {a.country || '—'}</div>
                              <div>Region: {a.regionName || '—'}</div>
                              <div>City: {a.city || '—'}</div>
                              <div>Timezone: {a.timezone || '—'}</div>
                              <div>
                                Coordinates:{' '}
                                {a.latitude != null ? `${a.latitude}, ${a.longitude}` : '—'}
                              </div>
                            </div>
                          </div>
                          <div>
                            <h3 className="text-xs uppercase text-gray-500 mb-2">Device</h3>
                            <div className="text-sm text-gray-300 space-y-1">
                              <div>Browser: {a.browser || '—'}</div>
                              <div>Engine: {a.engine || '—'}</div>
                              <div>OS: {a.os || '—'}</div>
                              <div>CPU: {a.cpuArch || '—'}</div>
                              <div>Device: {a.deviceType || '—'}</div>
                              <div>Vendor: {a.deviceVendor || '—'}</div>
                              <div>Model: {a.deviceModel || '—'}</div>
                              <div>GPU: {a.webglRenderer || '—'}</div>
                              <div>Connection: {a.connectionType || '—'}</div>
                              <div>Beacon: {a.beaconMethod || '—'}</div>
                            </div>
                          </div>
                          <div>
                            <h3 className="text-xs uppercase text-gray-500 mb-2">Threat</h3>
                            <div className="flex flex-wrap gap-1 mb-2">
                              {(a.isVPN || a.isProxy) && <span className="badge badge-red text-xs">VPN/PROXY</span>}
                              {a.isTor && <span className="badge badge-critical text-xs">TOR</span>}
                              {a.isHosting && <span className="badge badge-amber text-xs">DATACENTER</span>}
                              {a.timezoneMismatch && <span className="badge badge-amber text-xs">TZ MISMATCH</span>}
                              {a.emailSent && <span className="badge badge-emerald text-xs">EMAIL SENT</span>}
                              {(() => {
                                const ti: any = a.threatIntel;
                                const tags: string[] = Array.isArray(ti)
                                  ? ti
                                  : Array.isArray(ti?.tags)
                                  ? ti.tags
                                  : [];
                                return tags.map((t) => (
                                  <span key={t} className="badge badge-red text-xs">{String(t).toUpperCase()}</span>
                                ));
                              })()}
                            </div>
                            <div className="text-sm text-gray-300 space-y-1">
                              <div>Token: {a.token?.name || '—'}</div>
                              <div>Dept: {a.token?.deployedDept || '—'}</div>
                              {a.canvasHash && (
                                <div>Canvas: <span className="font-mono text-xs">{a.canvasHash}</span></div>
                              )}
                              {a.audioHash && (
                                <div>Audio: <span className="font-mono text-xs">{a.audioHash}</span></div>
                              )}
                              {a.fonts && a.fonts.length > 0 && (
                                <div className="text-xs">Fonts ({a.fonts.length}): {a.fonts.slice(0, 5).join(', ')}…</div>
                              )}
                              {a.languages && a.languages.length > 0 && (
                                <div className="text-xs">Languages: {a.languages.join(', ')}</div>
                              )}
                            </div>
                          </div>
                        </div>

                        {a.webrtcRealIP && (
                          <div className="mt-3 bg-red-500/10 border border-red-500/40 rounded-lg px-3 py-2 text-red-300 text-sm">
                            ⚠️ WebRTC Real IP (bypassed VPN):{' '}
                            <span className="font-mono">{a.webrtcRealIP}</span>
                          </div>
                        )}

                        {a.fingerprint && (
                          <div className="mt-3">
                            <h3 className="text-xs uppercase text-gray-500 mb-2">Fingerprint</h3>
                            <div className="text-sm text-gray-300 grid grid-cols-2 md:grid-cols-4 gap-2">
                              {Object.entries(a.fingerprint).map(([k, v]) => {
                                const display =
                                  v == null
                                    ? '—'
                                    : typeof v === 'object'
                                    ? Object.entries(v as Record<string, any>)
                                        .filter(([, vv]) => vv != null && vv !== '')
                                        .map(([kk, vv]) => `${kk}=${typeof vv === 'object' ? JSON.stringify(vv) : String(vv)}`)
                                        .join(', ') || '—'
                                    : String(v);
                                return (
                                  <div key={k} className="break-all">
                                    <span className="text-gray-500">{k}:</span>{' '}
                                    <span className="font-mono text-xs">{display}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="mt-3">
                          <h3 className="text-xs uppercase text-gray-500 mb-2">Raw Headers</h3>
                          <pre className="rounded-xl p-3 text-xs text-gray-300 max-h-60 overflow-auto" style={{ background: 'rgba(2,6,23,0.7)', border: '1px solid var(--line)' }}>
                            {JSON.stringify(a.rawHeaders || {}, null, 2)}
                          </pre>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
