import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MapContainer, TileLayer, Marker, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
  BarChart,
  Bar
} from 'recharts';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, AlertTriangle, Activity, Globe2 } from 'lucide-react';
import { getStats } from '../lib/api';
import { useSocket } from '../hooks/useSocket';
import RiskBadge from '../components/RiskBadge';
import CountryFlag from '../components/CountryFlag';
import { formatDistanceToNow } from 'date-fns';

const riskColor = (risk: string) => {
  const l = (risk || 'low').toLowerCase();
  if (l === 'critical') return '#dc2626';
  if (l === 'high') return '#ef4444';
  if (l === 'medium') return '#f59e0b';
  return '#10b981';
};

function makeMarkerIcon(risk: string) {
  const color = riskColor(risk);
  return L.divIcon({
    className: '',
    iconSize: [14, 14],
    html: `<div style="position:relative">
      <div style="width:14px;height:14px;background:${color};border-radius:50%;opacity:0.95;box-shadow:0 0 8px ${color}"></div>
      <div style="position:absolute;inset:0;width:14px;height:14px;background:${color};border-radius:50%;animation:sonar 2s ease-out infinite"></div>
    </div>`
  });
}

export default function Dashboard() {
  const qc = useQueryClient();
  const { latestAlert } = useSocket();

  const { data: stats, isLoading } = useQuery({
    queryKey: ['stats'],
    queryFn: getStats,
    refetchInterval: 30000
  });

  useEffect(() => {
    if (!latestAlert) return;
    toast.error(
      `🚨 ${latestAlert.token.name} triggered — ${latestAlert.alert.city || 'Unknown'}, ${
        latestAlert.alert.country || 'Unknown'
      }`
    );
    qc.invalidateQueries({ queryKey: ['stats'] });
    qc.invalidateQueries({ queryKey: ['alerts'] });
  }, [latestAlert, qc]);

  const cards = [
    { icon: Shield, label: 'Total Tokens', value: stats?.totalTokens ?? 0, accent: 'from-cyan-400 to-cyan-600', text: 'text-cyan-300' },
    { icon: AlertTriangle, label: 'Alerts Today', value: stats?.alertsToday ?? 0, accent: 'from-rose-400 to-rose-600', text: 'text-rose-300' },
    { icon: Activity, label: 'Active Tokens', value: stats?.activeTokens ?? 0, accent: 'from-emerald-400 to-emerald-600', text: 'text-emerald-300' },
    { icon: Globe2, label: 'Countries Hit', value: stats?.countriesHit ?? 0, accent: 'from-violet-400 to-violet-600', text: 'text-violet-300' }
  ];

  const mapAlerts = (stats?.recentAlerts || []).filter(
    (a) => a.latitude != null && a.longitude != null
  );

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gradient">Dashboard</h1>
          <p className="text-sm text-gray-500 mt-1">
            Real-time breach telemetry from deployed honey files
          </p>
        </div>
        <div className="text-xs text-gray-500">
          {new Date().toLocaleString('en-US', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map(({ icon: Icon, label, value, accent, text }) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="stat-card flex items-center gap-4"
          >
            <div className={`p-3 rounded-xl bg-gradient-to-br ${accent} bg-opacity-20`} style={{ filter: 'saturate(1.1)' }}>
              <Icon className="text-slate-900" size={22} />
            </div>
            <div className="flex-1">
              <div className="text-[10px] text-gray-400 uppercase tracking-widest font-semibold">{label}</div>
              <div className={`text-3xl font-bold ${text} mt-1`}>{value}</div>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="card lg:col-span-3 relative overflow-hidden" style={{ height: 420 }}>
          <div className="flex items-center justify-between mb-3">
            <div className="section-title">Global Activity Map</div>
            <span className="badge badge-cyan">{mapAlerts.length} locations</span>
          </div>
          <div style={{ height: 360 }} className="rounded-lg overflow-hidden">
            <MapContainer
              center={[20, 0]}
              zoom={2}
              style={{ width: '100%', height: '100%' }}
              scrollWheelZoom
            >
              <TileLayer
                url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>'
              />
              {mapAlerts.map((a) => (
                <Marker
                  key={a.id}
                  position={[a.latitude as number, a.longitude as number]}
                  icon={makeMarkerIcon(a.riskLevel)}
                >
                  <Tooltip>
                    <div className="text-xs">
                      <div>IP: {a.ipAddress}</div>
                      <div>
                        {a.city || 'Unknown'}, {a.country || 'Unknown'}
                      </div>
                      <div>Risk: {a.riskLevel}</div>
                    </div>
                  </Tooltip>
                </Marker>
              ))}
            </MapContainer>
          </div>
          {!isLoading && mapAlerts.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-gray-500 bg-gray-950/80 px-4 py-2 rounded-lg border border-gray-800">
                No alerts yet — honey files are waiting...
              </div>
            </div>
          )}
        </div>

        <div className="card lg:col-span-2" style={{ height: 420 }}>
          <div className="flex items-center justify-between mb-3">
            <div className="section-title">Recent Alerts</div>
            <span className="badge badge-violet">{stats?.recentAlerts?.length || 0}</span>
          </div>
          <div className="space-y-2 overflow-auto" style={{ maxHeight: 360 }}>
            <AnimatePresence initial={false}>
              {(stats?.recentAlerts || []).map((a) => (
                <motion.div
                  key={a.id}
                  initial={{ opacity: 0, x: 40 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-3 p-2.5 rounded-xl border border-white/5 bg-white/[0.02] hover:bg-white/[0.04] transition-colors"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ background: riskColor(a.riskLevel) }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-200 truncate">
                      <span className="font-mono">{a.ipAddress}</span>{' '}
                      <CountryFlag code={a.countryCode} />{' '}
                      <span className="text-gray-400">{a.city || '—'}</span>
                    </div>
                    <div className="text-xs text-gray-500 truncate">
                      {a.token?.name || 'Unknown token'} •{' '}
                      {formatDistanceToNow(new Date(a.triggeredAt), { addSuffix: true })}
                    </div>
                  </div>
                  <RiskBadge level={a.riskLevel} />
                </motion.div>
              ))}
            </AnimatePresence>
            {!isLoading && (!stats?.recentAlerts || stats.recentAlerts.length === 0) && (
              <div className="text-sm text-gray-500 text-center py-10">No alerts yet.</div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card" style={{ height: 300 }}>
          <div className="section-title mb-3">Alerts — Last 30 Days</div>
          <ResponsiveContainer width="100%" height="85%">
            <LineChart data={stats?.alertsByDay || []}>
              <defs>
                <linearGradient id="alertLine" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#06b6d4" />
                  <stop offset="100%" stopColor="#a855f7" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" />
              <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis stroke="#64748b" allowDecimals={false} />
              <RTooltip
                contentStyle={{ background: 'rgba(11,18,32,0.95)', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 8 }}
                labelStyle={{ color: '#cbd5e1' }}
              />
              <Line type="monotone" dataKey="count" stroke="url(#alertLine)" strokeWidth={2.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="card" style={{ height: 300 }}>
          <div className="section-title mb-3">Top Triggered Tokens</div>
          <ResponsiveContainer width="100%" height="85%">
            <BarChart data={stats?.topTokens || []}>
              <defs>
                <linearGradient id="topBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a855f7" />
                  <stop offset="100%" stopColor="#06b6d4" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" />
              <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis stroke="#64748b" allowDecimals={false} />
              <RTooltip
                contentStyle={{ background: 'rgba(11,18,32,0.95)', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 8 }}
                labelStyle={{ color: '#cbd5e1' }}
              />
              <Bar dataKey="triggerCount" fill="url(#topBar)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
