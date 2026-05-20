import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Download, Eye, Power, Plus, AlertTriangle, FileText, Trash2 } from 'lucide-react';
import {
  getTokens,
  downloadToken,
  deactivateToken,
  purgeToken,
  getBeaconUrl,
  downloadReport,
  HoneyToken
} from '../lib/api';
import FileTypeBadge from '../components/FileTypeBadge';
import CreateTokenModal from '../components/CreateTokenModal';
import { formatDistanceToNow } from 'date-fns';

export default function Tokens() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);

  const { data: tokens, isLoading } = useQuery({
    queryKey: ['tokens'],
    queryFn: getTokens
  });

  const { data: beacon } = useQuery({
    queryKey: ['beacon-url'],
    queryFn: getBeaconUrl
  });

  const onDownload = async (t: HoneyToken) => {
    try {
      await downloadToken(t.id, t.name, t.fileType);
      toast.success('Download started');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Download failed');
    }
  };

  const onReport = async (t: HoneyToken) => {
    if (t.triggerCount === 0) {
      toast.error('No alerts yet — nothing to report');
      return;
    }
    try {
      await downloadReport(t.id, t.name);
      toast.success('Incident report downloaded');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Report generation failed');
    }
  };

  const onDeactivate = async (t: HoneyToken) => {
    if (!confirm(`Deactivate "${t.name}"? Existing alerts will be preserved.`)) return;
    try {
      await deactivateToken(t.id);
      toast.success('Token deactivated');
      qc.invalidateQueries({ queryKey: ['tokens'] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to deactivate');
    }
  };

  const onPurge = async (t: HoneyToken) => {
    if (
      !confirm(
        `Permanently delete "${t.name}" and its ${t.triggerCount} alert(s)? This cannot be undone.`
      )
    )
      return;
    try {
      await purgeToken(t.id);
      toast.success('Token deleted');
      qc.invalidateQueries({ queryKey: ['tokens'] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to delete');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gradient">Honey Files</h1>
          <p className="text-sm text-gray-500 mt-1">Deploy decoy files that alert on access</p>
        </div>
        <button className="btn-primary" onClick={() => setShowCreate(true)}>
          <Plus size={16} /> Create New
        </button>
      </div>

      {beacon && beacon.isPublic === false && (
        <div className="card flex gap-3" style={{ borderColor: 'rgba(244, 63, 94, 0.4)', background: 'rgba(244, 63, 94, 0.06)' }}>
          <AlertTriangle className="text-red-400 flex-shrink-0" size={20} />
          <div className="text-sm text-red-200">
            <div className="font-semibold">Beacon not publicly accessible</div>
            <div className="text-red-300/80 mt-1">
              Current beacon URL: <code className="text-red-200">{beacon.beaconBaseUrl}</code>
              <br />
              Run <code className="bg-red-500/10 px-1 rounded">ngrok http 3001</code> and set{' '}
              <code className="bg-red-500/10 px-1 rounded">BEACON_BASE_URL=https://xxxx.ngrok.io</code> in{' '}
              <code>backend/.env</code>.
              <br />
              Files created now will NOT track attackers outside your network.
            </div>
          </div>
        </div>
      )}

      <div className="card p-0 overflow-hidden">
        <table className="table-modern">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Department</th>
              <th>Status</th>
              <th>Triggers</th>
              <th>Last Seen</th>
              <th>Planted By</th>
              <th className="text-right">Actions</th>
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
            {!isLoading && (!tokens || tokens.length === 0) && (
              <tr>
                <td colSpan={8} className="text-center text-gray-500 py-12">
                  No honey files yet. Create your first trap.
                </td>
              </tr>
            )}
            {tokens?.map((t) => (
              <tr key={t.id}>
                <td className="font-medium">
                  {t.name}
                  {t.sourceMode === 'uploaded' && (
                    <span
                      className="ml-2 badge badge-amber text-xs"
                      title={t.injectedLayers || 'injected'}
                    >
                      UPLOADED
                    </span>
                  )}
                </td>
                <td>
                  <FileTypeBadge type={t.fileType} />
                </td>
                <td className="text-gray-400">{t.deployedDept || '—'}</td>
                <td>
                  <span
                    className={`badge ${
                      t.status === 'active' ? 'badge-emerald' : 'badge-slate'
                    }`}
                  >
                    {t.status}
                  </span>
                </td>
                <td className="font-mono font-bold text-cyan-300">{t.triggerCount}</td>
                <td className="text-gray-400 text-sm">
                  {t.lastTriggered
                    ? formatDistanceToNow(new Date(t.lastTriggered), { addSuffix: true })
                    : '—'}
                </td>
                <td className="text-gray-400 text-sm">{t.deployedBy || '—'}</td>
                <td className="text-right">
                  <div className="flex gap-1 justify-end">
                    <button
                      onClick={() => onDownload(t)}
                      className="btn-ghost"
                      title="Download file"
                    >
                      <Download size={16} />
                    </button>
                    <Link to={`/trail/${t.id}`} className="btn-ghost" title="View trail">
                      <Eye size={16} />
                    </Link>
                    <button
                      onClick={() => onReport(t)}
                      className="btn-ghost"
                      title="Download incident report"
                      disabled={t.triggerCount === 0}
                    >
                      <FileText size={16} />
                    </button>
                    {t.status === 'inactive' && (
                      <button
                        onClick={() => onPurge(t)}
                        className="btn-ghost text-red-400 hover:text-red-300"
                        title="Permanently delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                    <button
                      onClick={() => onDeactivate(t)}
                      className="btn-ghost"
                      title="Deactivate"
                      disabled={t.status === 'inactive'}
                    >
                      <Power size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showCreate && (
        <CreateTokenModal
          onClose={() => setShowCreate(false)}
          onCreated={() => qc.invalidateQueries({ queryKey: ['tokens'] })}
        />
      )}
    </div>
  );
}
