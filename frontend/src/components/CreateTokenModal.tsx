import { useState, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import { X, Upload, FilePlus, Loader2, ShieldCheck } from 'lucide-react';
import { api, createToken, downloadToken, fetchMyPublicIps, HoneyToken } from '../lib/api';

const HINTS: Record<string, string> = {
  HTML: 'Best — works in any browser, captures WebRTC real IP and full fingerprint',
  PDF: 'Multi-layer PDF triggers (OpenAction + JS + link + submit) — fires on open in Acrobat / Edge / mobile browsers'
};

const DEPTS = ['HR', 'Finance', 'IT', 'Legal', 'Executive', 'Custom'];

type Tab = 'generate' | 'upload';

export default function CreateTokenModal({
  onClose,
  onCreated
}: {
  onClose: () => void;
  onCreated: (t: HoneyToken) => void;
}) {
  const [tab, setTab] = useState<Tab>('generate');

  // Generate tab state
  const [name, setName] = useState('');
  const [fileType, setFileType] = useState('HTML');
  const [deployedDept, setDeployedDept] = useState('HR');
  const [deployedTo, setDeployedTo] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Upload tab state
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadDept, setUploadDept] = useState('HR');
  const [uploadDeployedTo, setUploadDeployedTo] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [myIps, setMyIps] = useState<string[]>([]);
  useEffect(() => {
    fetchMyPublicIps().then(setMyIps);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const token = await createToken({
        name,
        fileType,
        deployedDept,
        deployedTo,
        description,
        creatorIps: myIps
      });
      toast.success(`Honey file deployed — token ${token.tokenId.substring(0, 8)}`);
      try {
        await downloadToken(token.id, token.name, token.fileType);
      } catch (dlErr) {
        console.error('download after create failed', dlErr);
      }
      onCreated(token);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to create token');
    } finally {
      setSubmitting(false);
    }
  };

  const submitUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      toast.error('Select a file first');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (uploadDept) fd.append('deployedDept', uploadDept);
      if (uploadDeployedTo) fd.append('deployedTo', uploadDeployedTo);
      if (uploadDesc) fd.append('description', uploadDesc);
      myIps.forEach((ip) => fd.append('creatorIps', ip));
      const r = await api.post('/api/tokens/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const token = r.data as HoneyToken & { injection?: { layers: string[] } };
      const layers = token.injection?.layers?.join(', ') || 'ok';
      toast.success(`Injected beacons into ${file.name} (${layers})`);
      try {
        await downloadToken(token.id, token.name, token.fileType);
      } catch (e) {
        console.error('download after upload failed', e);
      }
      onCreated(token);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) setFile(f);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
      <div className="card w-full max-w-lg relative max-h-[90vh] overflow-y-auto my-auto">
        <button className="absolute top-3 right-3 text-gray-500 hover:text-gray-200" onClick={onClose}>
          <X size={18} />
        </button>
        <h2 className="text-xl font-bold text-gray-100 mb-1">Deploy Honey File</h2>
        <p className="text-sm text-gray-500 mb-4">
          Generate a decoy file from scratch, or inject beacons into an existing file you own.
        </p>

        <div className="text-xs text-emerald-300/80 bg-emerald-500/5 border border-emerald-500/30 rounded px-3 py-2 mb-4 flex items-start gap-2">
          <ShieldCheck size={14} className="mt-0.5 flex-shrink-0" />
          <span>
            Self-suppress is on: opens from{' '}
            <code className="font-mono">{myIps.length ? myIps.join(', ') : '…detecting'}</code>{' '}
            (and your network's server-observed IP) won't trigger alerts. Add more trusted IPs in{' '}
            <b>Settings → IP Allowlist</b>.
          </span>
        </div>

        <div className="flex gap-1 mb-4 border-b border-gray-800">
          <button
            onClick={() => setTab('generate')}
            className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 flex items-center gap-2 ${
              tab === 'generate'
                ? 'border-cyan-500 text-cyan-300'
                : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}
          >
            <FilePlus size={14} /> Generate
          </button>
          <button
            onClick={() => setTab('upload')}
            className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 flex items-center gap-2 ${
              tab === 'upload'
                ? 'border-cyan-500 text-cyan-300'
                : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}
          >
            <Upload size={14} /> Upload existing file
          </button>
        </div>

        {tab === 'generate' && (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Token Name *</label>
              <input
                required
                className="input-field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., HR-Salary-2024, AWS-Credentials"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">File Type *</label>
              <select
                className="input-field"
                value={fileType}
                onChange={(e) => setFileType(e.target.value)}
              >
                <option value="HTML">HTML</option>
                <option value="PDF">PDF</option>
              </select>
              <div className="text-xs text-gray-500 mt-1">{HINTS[fileType]}</div>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Department</label>
              <select
                className="input-field"
                value={deployedDept}
                onChange={(e) => setDeployedDept(e.target.value)}
              >
                {DEPTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Deploy Location</label>
              <input
                className="input-field"
                value={deployedTo}
                onChange={(e) => setDeployedTo(e.target.value)}
                placeholder="e.g., HR File Server, SharePoint /Finance/"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Description</label>
              <textarea
                className="input-field"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Context about this honey file"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button type="button" className="btn-ghost flex-1" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn-primary flex-1 disabled:opacity-60">
                {submitting ? 'Creating…' : 'Deploy & Download'}
              </button>
            </div>
          </form>
        )}

        {tab === 'upload' && (
          <form onSubmit={submitUpload} className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition ${
                dragOver
                  ? 'border-cyan-400 bg-cyan-500/5'
                  : file
                  ? 'border-emerald-500/50 bg-emerald-500/5'
                  : 'border-gray-700 bg-gray-900/50 hover:border-gray-600'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.html,.htm,application/pdf,text/html"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <Upload className="mx-auto text-gray-500 mb-2" size={32} />
              {file ? (
                <div>
                  <div className="font-mono text-sm text-emerald-300">{file.name}</div>
                  <div className="text-xs text-gray-500 mt-1">
                    {(file.size / 1024).toFixed(1)} KB — click to change
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-sm text-gray-300">
                    Drag & drop your PDF or HTML file
                  </div>
                  <div className="text-xs text-gray-500 mt-1">or click to browse (max 25 MB)</div>
                </div>
              )}
            </div>
            <div className="text-xs text-amber-300/80 bg-amber-500/10 border border-amber-500/30 rounded px-3 py-2">
              Beacon URLs are injected into your file without changing visible content. The original
              file is preserved, and every download returns the same tracked copy.
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">Department</label>
              <select
                className="input-field"
                value={uploadDept}
                onChange={(e) => setUploadDept(e.target.value)}
              >
                {DEPTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Deploy Location</label>
              <input
                className="input-field"
                value={uploadDeployedTo}
                onChange={(e) => setUploadDeployedTo(e.target.value)}
                placeholder="e.g., Shared Drive /Finance/Private"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Description</label>
              <textarea
                className="input-field"
                rows={2}
                value={uploadDesc}
                onChange={(e) => setUploadDesc(e.target.value)}
                placeholder="Where is this file planted and why?"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button type="button" className="btn-ghost flex-1" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || !file}
                className="btn-primary flex-1 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {uploading ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}
                {uploading ? 'Injecting…' : 'Inject Beacons & Download'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
