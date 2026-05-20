import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Mail, Check, X, Send, ShieldOff } from 'lucide-react';
import {
  getBeaconUrl,
  getSettings,
  updateEmailSettings,
  sendTestEmail
} from '../lib/api';
import ChipInput from '../components/ChipInput';

function getUser() {
  try {
    return JSON.parse(localStorage.getItem('decoydna_user') || '{}');
  } catch {
    return {};
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Permissive — the backend has the authoritative IP/CIDR matcher; this
// is just a soft client-side guard so users don't paste obvious junk.
const IP_RULE_RE = /^([0-9a-f:.]+)(\/\d{1,3})?$/i;

export default function Settings() {
  const user = getUser();
  const qc = useQueryClient();
  const { data: beacon } = useQuery({ queryKey: ['beacon-url'], queryFn: getBeaconUrl });
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: getSettings });

  const [emails, setEmails] = useState<string[]>([]);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [allowlist, setAllowlist] = useState<string[]>([]);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingAllowlist, setSavingAllowlist] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  useEffect(() => {
    if (settings?.org) {
      const raw = settings.org.alertEmail || '';
      setEmails(
        raw
          .split(/[,;\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      );
      setEmailEnabled(settings.org.emailEnabled ?? true);
      setAllowlist(settings.org.alertAllowlist || []);
    }
  }, [settings]);

  const copy = (val: string) => {
    navigator.clipboard.writeText(val);
    toast.success('Copied');
  };

  const saveEmail = async () => {
    setSavingEmail(true);
    try {
      await updateEmailSettings({
        alertEmail: emails.length ? emails : null,
        emailEnabled
      });
      toast.success('Email settings saved');
      qc.invalidateQueries({ queryKey: ['settings'] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to save');
    } finally {
      setSavingEmail(false);
    }
  };

  const saveAllowlist = async () => {
    setSavingAllowlist(true);
    try {
      await updateEmailSettings({ alertAllowlist: allowlist });
      toast.success(`Allowlist saved (${allowlist.length} entries)`);
      qc.invalidateQueries({ queryKey: ['settings'] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to save allowlist');
    } finally {
      setSavingAllowlist(false);
    }
  };

  const testSmtp = async () => {
    if (!emails.length) {
      toast.error('Add an alert email first');
      return;
    }
    setTestingSmtp(true);
    try {
      const r = await sendTestEmail(emails[0]);
      toast.success(`Test email sent to ${r.to}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Test failed');
    } finally {
      setTestingSmtp(false);
    }
  };

  const email = settings?.email;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-100">Settings</h1>
        <p className="text-sm text-gray-500">Organization, beacon, email, and account configuration</p>
      </div>

      <div className="card">
        <h2 className="font-semibold text-gray-200 mb-3 flex items-center gap-2">
          <Mail size={18} /> Email Alerts
        </h2>

        <div className="text-sm space-y-4">
          <div className="flex items-center gap-3 text-xs">
            <span className="text-gray-500">SMTP server:</span>
            {email?.configured ? (
              <span className="badge badge-emerald inline-flex items-center gap-1">
                <Check size={12} /> {email.host} ({email.user})
              </span>
            ) : (
              <span className="badge badge-red inline-flex items-center gap-1">
                <X size={12} /> Not configured in .env
              </span>
            )}
            {email?.configured && email?.verified && (
              <span className="badge badge-emerald text-xs">Verified</span>
            )}
          </div>

          <div>
            <span className="text-gray-400 text-xs uppercase block mb-2">
              Alert destination email(s)
            </span>
            <ChipInput
              ariaLabel="Add alert email"
              values={emails}
              onChange={setEmails}
              placeholder="security@your-company.com"
              normalize={(v) => v.toLowerCase()}
              validate={(v) => (EMAIL_RE.test(v) ? null : 'Not a valid email address')}
            />
            <p className="text-xs text-gray-500 mt-2">
              Breach alerts for <b>{settings?.org?.name || 'this organization'}</b> are sent to
              every email above. Press <kbd>Enter</kbd> or click <i>Add</i> to add another.
              If empty, falls back to your admin login email.
            </p>
          </div>

          <label className="flex items-center gap-2 text-gray-300">
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>Enable email alerts for this organization</span>
          </label>

          <div className="flex gap-2">
            <button className="btn-primary flex items-center gap-2" onClick={saveEmail} disabled={savingEmail}>
              {savingEmail ? 'Saving…' : 'Save'}
            </button>
            <button
              className="btn-ghost flex items-center gap-2"
              onClick={testSmtp}
              disabled={testingSmtp || !email?.configured || !emails.length}
              title={
                !email?.configured
                  ? 'SMTP not configured'
                  : !emails.length
                  ? 'Add at least one email'
                  : 'Send a test email'
              }
            >
              <Send size={14} /> {testingSmtp ? 'Sending…' : 'Send test email'}
            </button>
          </div>

          {!email?.configured && (
            <div className="mt-2 p-3 bg-amber-500/10 border border-amber-500/30 rounded text-xs text-amber-200">
              Set <code>SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS</code> in <code>backend/.env</code> then
              restart backend to enable email delivery.
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <h2 className="font-semibold text-gray-200 mb-3 flex items-center gap-2">
          <ShieldOff size={18} /> IP Allowlist
        </h2>
        <p className="text-xs text-gray-500 mb-3">
          Beacon hits from these IPs / CIDRs are <b>completely ignored</b> — no alert in the
          dashboard, no email, no realtime notification. Use this for your own networks, office
          IPs, and known scanners. Press <kbd>Enter</kbd> or click <i>Add</i> after each entry.
          Examples: <code>192.168.1.0/24</code>, <code>10.0.0.5</code>,{' '}
          <code>2409:40c4::/32</code>.
        </p>
        <ChipInput
          ariaLabel="Add allowed IP or CIDR"
          values={allowlist}
          onChange={setAllowlist}
          placeholder="e.g. 192.168.1.0/24"
          normalize={(v) => v.toLowerCase()}
          validate={(v) => (IP_RULE_RE.test(v) ? null : 'Use an IP or CIDR (e.g. 1.2.3.0/24)')}
          chipClassName="inline-flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 rounded px-2 py-1 text-xs font-mono"
        />
        <div className="flex gap-2 mt-3">
          <button className="btn-primary" onClick={saveAllowlist} disabled={savingAllowlist}>
            {savingAllowlist ? 'Saving…' : 'Save allowlist'}
          </button>
        </div>
      </div>

      <div className="card">
        <h2 className="font-semibold text-gray-200 mb-3">Organization</h2>
        <div className="text-sm text-gray-300 space-y-2">
          <div>
            <span className="text-gray-500">Name:</span>{' '}
            <span>{settings?.org?.name || '—'}</span>
          </div>
          <div>
            <span className="text-gray-500">Organization ID:</span>{' '}
            <span className="font-mono">{user.orgId || '—'}</span>
          </div>
          <div>
            <span className="text-gray-500">Role:</span> {user.role || '—'}
          </div>
        </div>
      </div>

      <div className="card">
        <h2 className="font-semibold text-gray-200 mb-3">Beacon Configuration</h2>
        <div className="text-sm text-gray-300 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-gray-500">Current URL:</span>
            <code className="font-mono bg-gray-950 border border-gray-800 rounded px-2 py-1">
              {beacon?.beaconBaseUrl || '—'}
            </code>
            <button
              className="btn-ghost"
              onClick={() => beacon?.beaconBaseUrl && copy(beacon.beaconBaseUrl)}
            >
              <Copy size={14} />
            </button>
          </div>
          <div>
            <span className="text-gray-500">Status:</span>{' '}
            {beacon?.isPublic ? (
              <span className="badge badge-emerald">Publicly accessible</span>
            ) : (
              <span className="badge badge-red">Local only</span>
            )}
          </div>
        </div>

        <h3 className="text-sm uppercase text-gray-500 mt-6 mb-2">Quick Start — Ngrok</h3>
        <ol className="text-sm text-gray-300 list-decimal pl-5 space-y-1">
          <li>
            Install ngrok:{' '}
            <code className="font-mono bg-gray-950 border border-gray-800 rounded px-2 py-0.5">
              brew install ngrok
            </code>{' '}
            or{' '}
            <a className="text-cyan-400 underline" href="https://ngrok.com/download" target="_blank" rel="noreferrer">
              download here
            </a>
          </li>
          <li>
            Start tunnel:{' '}
            <code className="font-mono bg-gray-950 border border-gray-800 rounded px-2 py-0.5">
              ngrok http 3001
            </code>
          </li>
          <li>Copy the https URL from ngrok output</li>
          <li>
            In <code>backend/.env</code>, set{' '}
            <code className="font-mono">BEACON_BASE_URL=https://xxxx.ngrok.io</code>
          </li>
          <li>Restart the backend</li>
        </ol>
      </div>

      <div className="card">
        <h2 className="font-semibold text-gray-200 mb-3">Account</h2>
        <div className="text-sm text-gray-300 space-y-2">
          <div>
            <span className="text-gray-500">Email:</span> {user.email || '—'}
          </div>
          <div>
            <span className="text-gray-500">Role:</span> {user.role || '—'}
          </div>
        </div>
      </div>
    </div>
  );
}
