import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { login, register } from '../lib/api';

export default function Login() {
  const nav = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result =
        mode === 'login'
          ? await login(email, password)
          : await register(email, password, orgName);
      localStorage.setItem('decoydna_token', result.token);
      localStorage.setItem('decoydna_user', JSON.stringify(result.user));
      toast.success(mode === 'login' ? 'Signed in' : 'Account created');
      nav('/dashboard');
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Something went wrong';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 relative">
      {/* aurora glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(600px 400px at 50% 30%, rgba(168,85,247,0.18), transparent 70%), radial-gradient(500px 300px at 30% 70%, rgba(6,182,212,0.18), transparent 70%)'
        }}
      />
      <div className="card w-full max-w-md relative z-10">
        <div className="text-center mb-6">
          <div
            className="w-12 h-12 mx-auto mb-3 rounded-2xl flex items-center justify-center text-xl"
            style={{
              background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
              boxShadow: '0 8px 24px -8px rgba(6,182,212,0.6)'
            }}
          >
            🛡
          </div>
          <div className="text-3xl font-bold text-gradient">DecoyDNA</div>
          <div className="text-sm text-gray-400 mt-1">Breach Detection System</div>
        </div>

        <div
          className="flex rounded-xl p-1 mb-6"
          style={{ background: 'rgba(2,6,23,0.6)', border: '1px solid var(--line)' }}
        >
          <button
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              mode === 'login' ? 'text-slate-900' : 'text-gray-400 hover:text-gray-200'
            }`}
            style={
              mode === 'login'
                ? {
                    background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                    boxShadow: '0 4px 14px -4px rgba(6,182,212,0.5)'
                  }
                : {}
            }
            onClick={() => setMode('login')}
          >
            Sign in
          </button>
          <button
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              mode === 'register' ? 'text-slate-900' : 'text-gray-400 hover:text-gray-200'
            }`}
            style={
              mode === 'register'
                ? {
                    background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                    boxShadow: '0 4px 14px -4px rgba(6,182,212,0.5)'
                  }
                : {}
            }
            onClick={() => setMode('register')}
          >
            Create account
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs text-gray-400 mb-1">Organization name</label>
              <input
                type="text"
                required
                className="input-field"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Acme Security"
              />
            </div>
          )}
          <div>
            <label className="block text-xs text-gray-400 mb-1">Email</label>
            <input
              type="email"
              required
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 6 : undefined}
              className="input-field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {error && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} className="btn-primary w-full disabled:opacity-60">
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
