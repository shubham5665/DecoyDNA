import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MapContainer, TileLayer, Marker, Tooltip, Polyline } from 'react-leaflet';
import L from 'leaflet';
import { motion } from 'framer-motion';
import { format, formatDistanceToNow } from 'date-fns';
import { getTokenAlerts, downloadReport, Alert } from '../lib/api';
import { toast } from 'sonner';
import { FileText } from 'lucide-react';
import FileTypeBadge from '../components/FileTypeBadge';
import CountryFlag from '../components/CountryFlag';

const nodeColor = (a: Alert, index: number) => {
  if (a.riskLevel === 'critical') return '#dc2626';
  if (index === 0) {
    return a.country === 'Internal Network' ? '#10b981' : '#facc15';
  }
  if (index >= 2 && a.riskLevel === 'high') return '#ef4444';
  if (a.isVPN || a.isProxy) return '#f97316';
  return '#22d3ee';
};

const makeIcon = (color: string, n: number) =>
  L.divIcon({
    className: '',
    iconSize: [28, 28],
    html: `<div style="width:28px;height:28px;background:${color};color:#000;font-weight:bold;display:flex;align-items:center;justify-content:center;border-radius:50%;box-shadow:0 0 10px ${color}">${n}</div>`
  });

export default function Trail() {
  const { tokenId } = useParams<{ tokenId: string }>();
  const { data, isLoading } = useQuery({
    queryKey: ['trail', tokenId],
    queryFn: () => getTokenAlerts(tokenId!),
    enabled: !!tokenId
  });

  if (isLoading || !data) {
    return <div className="text-gray-500">Loading trail...</div>;
  }

  const token = data.token;
  const alerts = data.alerts;

  const countriesExternal = Array.from(
    new Set(alerts.map((a) => a.country).filter((c) => c && c !== 'Internal Network'))
  );
  const vpnDetected = alerts.some((a) => a.isVPN || a.isProxy);

  const mapPoints = alerts
    .filter((a) => a.latitude != null && a.longitude != null)
    .map((a) => ({
      pos: [a.latitude as number, a.longitude as number] as [number, number],
      a
    }));

  const first = alerts[0];
  const last = alerts[alerts.length - 1];

  let conclusion = '';
  if (first && last) {
    const firstLoc = `${first.city || 'Unknown'}, ${first.country || 'Unknown'}`;
    const lastLoc = `${last.city || 'Unknown'}, ${last.country || 'Unknown'}`;
    const firstAgo = formatDistanceToNow(new Date(first.triggeredAt), { addSuffix: true });
    const lastAgo = formatDistanceToNow(new Date(last.triggeredAt), { addSuffix: true });

    conclusion =
      `File deployed on ${format(new Date(token.deployedAt), 'PPP')}. ` +
      `First accessed ${firstAgo} from ${firstLoc}. ` +
      (countriesExternal.length > 1
        ? `File traveled through ${countriesExternal.length} countries: ${countriesExternal.join(', ')}. `
        : '') +
      (vpnDetected ? `Attacker used VPN/Proxy to mask identity. ` : '') +
      `Most recent access: ${lastLoc} ${lastAgo}.`;
  } else {
    conclusion = `File deployed on ${format(
      new Date(token.deployedAt),
      'PPP'
    )}. No accesses yet — the trap is armed.`;
  }

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-bold text-gradient">{token.name}</h1>
              <FileTypeBadge type={token.fileType} />
            </div>
          </div>
          <button
            className="btn-primary"
            disabled={alerts.length === 0}
            onClick={async () => {
              try {
                await downloadReport(token.id, token.name);
                toast.success('Report downloaded');
              } catch (err: any) {
                toast.error(err?.response?.data?.error || 'Report failed');
              }
            }}
          >
            <FileText size={14} /> Incident Report
          </button>
        </div>
        <div className="text-sm text-gray-400 mt-4 grid grid-cols-1 md:grid-cols-2 gap-y-1.5 gap-x-6">
          <div>
            <span className="text-gray-500">Planted in:</span>{' '}
            {token.deployedDept || '—'} department
          </div>
          <div>
            <span className="text-gray-500">Deploy location:</span>{' '}
            {token.deployedTo || '—'}
          </div>
          <div>
            <span className="text-gray-500">Planted by:</span> {token.deployedBy || '—'} on{' '}
            {format(new Date(token.deployedAt), 'PPp')}
          </div>
          <div>
            <span className="text-gray-500">Total triggers:</span>{' '}
            <span className="text-cyan-300 font-mono">{token.triggerCount}</span>
          </div>
        </div>
      </div>

      {countriesExternal.length >= 3 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="card font-semibold flex items-center gap-3"
          style={{
            borderColor: 'rgba(244,63,94,0.5)',
            background: 'linear-gradient(135deg, rgba(244,63,94,0.12), rgba(168,85,247,0.06))',
            boxShadow: '0 0 40px -10px rgba(244,63,94,0.4)'
          }}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400 pulse-dot" style={{ boxShadow: '0 0 14px rgba(244,63,94,0.8)' }} />
          <span className="text-rose-200">ACTIVE EXFILTRATION DETECTED</span>
          <span className="text-rose-300/80 font-normal">— file accessed from {countriesExternal.length} different countries</span>
        </motion.div>
      )}

      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, rgba(6,182,212,0.07), rgba(168,85,247,0.04))',
          borderColor: 'rgba(6,182,212,0.3)'
        }}
      >
        <div className="section-title mb-2">Analysis</div>
        <p className="text-gray-200 leading-relaxed">{conclusion}</p>
      </div>

      <div className="card">
        <div className="section-title mb-4">Access Timeline</div>
        {alerts.length === 0 && (
          <div className="text-sm text-gray-500 text-center py-8">
            No alerts have been recorded for this file yet.
          </div>
        )}
        <div className="relative">
          {alerts.map((a, idx) => {
            const color = nodeColor(a, idx);
            return (
              <motion.div
                key={a.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.07 }}
                className="flex gap-4 mb-4"
              >
                <div className="flex flex-col items-center">
                  <div
                    className="w-10 h-10 rounded-full font-bold flex items-center justify-center text-black"
                    style={{
                      background: color,
                      boxShadow: `0 0 10px ${color}`,
                      animation: a.riskLevel === 'critical' ? 'pulse 1.6s infinite' : undefined
                    }}
                  >
                    {idx + 1}
                  </div>
                  {idx < alerts.length - 1 && (
                    <div className="w-px flex-1 border-l border-dashed border-gray-700 mt-1" />
                  )}
                </div>
                <div className="flex-1 card-tight mb-2">
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-sm text-gray-400">
                      {format(new Date(a.triggeredAt), 'MMM dd yyyy, HH:mm')}
                      {a.timeSincePrevious ? ` (${a.timeSincePrevious})` : ''}
                    </div>
                    <span
                      className={`badge ${
                        a.riskLevel === 'critical'
                          ? 'badge-critical'
                          : a.riskLevel === 'high'
                          ? 'badge-red'
                          : a.riskLevel === 'medium'
                          ? 'badge-amber'
                          : 'badge-emerald'
                      }`}
                    >
                      {a.riskLevel?.toUpperCase()}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-300">
                    <div>
                      IP: <span className="font-mono">{a.ipAddress}</span>
                      {a.webrtcRealIP && (
                        <span className="ml-2 text-red-400 text-xs">
                          (WebRTC real: {a.webrtcRealIP})
                        </span>
                      )}
                    </div>
                    <div>
                      <CountryFlag code={a.countryCode} /> {a.city || '—'}
                      {a.regionName ? `, ${a.regionName}` : ''}, {a.country || '—'}
                    </div>
                    <div>ISP: {a.isp || '—'}</div>
                    <div>Org: {a.org || '—'}</div>
                    <div>ASN: {a.asn || '—'}</div>
                    <div>rDNS: {a.reverseDns || '—'}</div>
                    <div>
                      Browser: {a.browser || '—'} ({a.engine || '—'})
                    </div>
                    <div>OS: {a.os || '—'} · {a.cpuArch || '—'}</div>
                    <div>
                      Device: {a.deviceType || '—'}
                      {a.deviceVendor ? ` · ${a.deviceVendor}` : ''}
                    </div>
                    <div>GPU: {a.webglRenderer || '—'}</div>
                    <div className="md:col-span-2 flex flex-wrap gap-1 pt-1">
                      {(a.isVPN || a.isProxy) && (
                        <span className="badge badge-red text-xs">VPN/PROXY</span>
                      )}
                      {a.isTor && <span className="badge badge-critical text-xs">TOR</span>}
                      {a.isHosting && (
                        <span className="badge badge-amber text-xs">DATACENTER</span>
                      )}
                      {a.timezoneMismatch && (
                        <span className="badge badge-amber text-xs">TZ MISMATCH</span>
                      )}
                      {a.emailSent && (
                        <span className="badge badge-emerald text-xs">EMAIL SENT</span>
                      )}
                      {(() => {
                        const ti: any = a.threatIntel;
                        const tags: string[] = Array.isArray(ti)
                          ? ti
                          : Array.isArray(ti?.tags)
                          ? ti.tags
                          : [];
                        return tags.map((t) => (
                          <span key={t} className="badge badge-red text-xs">
                            {String(t).toUpperCase()}
                          </span>
                        ));
                      })()}
                    </div>
                    {(a.canvasHash || a.audioHash || (a.fonts && a.fonts.length > 0)) && (
                      <div className="md:col-span-2 mt-2 pt-2 border-t border-gray-800 text-xs text-gray-500">
                        <div className="font-semibold text-gray-400 mb-1">Fingerprint</div>
                        {a.canvasHash && (
                          <div>Canvas: <span className="font-mono">{a.canvasHash}</span></div>
                        )}
                        {a.audioHash && (
                          <div>Audio: <span className="font-mono">{a.audioHash}</span></div>
                        )}
                        {a.fonts && a.fonts.length > 0 && (
                          <div>Fonts ({a.fonts.length}): {a.fonts.slice(0, 6).join(', ')}…</div>
                        )}
                        {a.languages && a.languages.length > 0 && (
                          <div>Languages: {a.languages.join(', ')}</div>
                        )}
                        {a.connectionType && <div>Network: {a.connectionType}</div>}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      <div className="card" style={{ height: 420 }}>
        <div className="section-title mb-3">Travel Path</div>
        <div style={{ height: 360 }} className="rounded-lg overflow-hidden">
          <MapContainer center={[20, 0]} zoom={2} style={{ width: '100%', height: '100%' }}>
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              attribution='&copy; OSM &copy; CARTO'
            />
            {mapPoints.map((p, idx) => (
              <Marker
                key={p.a.id}
                position={p.pos}
                icon={makeIcon(nodeColor(p.a, idx), idx + 1)}
              >
                <Tooltip>
                  <div className="text-xs">
                    <div>#{p.a.alertSequence} {p.a.ipAddress}</div>
                    <div>
                      {p.a.city || 'Unknown'}, {p.a.country || 'Unknown'}
                    </div>
                    <div>Risk: {p.a.riskLevel}</div>
                  </div>
                </Tooltip>
              </Marker>
            ))}
            {mapPoints.length >= 2 && (
              <Polyline
                positions={mapPoints.map((p) => p.pos)}
                pathOptions={{ color: '#a855f7', weight: 2.5, dashArray: '6, 6', opacity: 0.8 }}
              />
            )}
          </MapContainer>
        </div>
      </div>
    </div>
  );
}
