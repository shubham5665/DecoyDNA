import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FileWarning,
  Bell,
  Settings as SettingsIcon,
  LogOut,
  ShieldHalf
} from 'lucide-react';
import { useSocket } from '../hooks/useSocket';

export default function Layout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const { isConnected } = useSocket();

  const logout = () => {
    localStorage.removeItem('decoydna_token');
    localStorage.removeItem('decoydna_user');
    navigate('/login');
  };

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link ${isActive ? 'nav-link-active' : ''}`;

  const userRaw = localStorage.getItem('decoydna_user');
  const user = userRaw ? JSON.parse(userRaw) : null;

  return (
    <div className="min-h-screen text-gray-100">
      <aside
        className="fixed inset-y-0 left-0 w-64 p-5 flex flex-col z-20"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 18, 32, 0.85) 0%, rgba(5, 7, 13, 0.85) 100%)',
          borderRight: '1px solid var(--line)',
          backdropFilter: 'blur(16px)'
        }}
      >
        <div className="mb-8">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                boxShadow: '0 6px 18px -6px rgba(6, 182, 212, 0.6)'
              }}
            >
              <ShieldHalf size={18} className="text-slate-900" />
            </div>
            <div>
              <div className="text-lg font-bold text-gradient leading-none">DecoyDNA</div>
              <div className="text-[10px] text-gray-500 mt-0.5 tracking-widest uppercase">
                Breach Detection
              </div>
            </div>
          </div>
        </div>

        <nav className="flex flex-col gap-1 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-gray-600 px-3 mb-1">
            Workspace
          </div>
          <NavLink to="/dashboard" className={navClass}>
            <LayoutDashboard size={17} />
            <span>Dashboard</span>
          </NavLink>
          <NavLink to="/tokens" className={navClass}>
            <FileWarning size={17} />
            <span>Honey Files</span>
          </NavLink>
          <NavLink to="/alerts" className={navClass}>
            <Bell size={17} />
            <span>Alerts</span>
          </NavLink>
          <NavLink to="/settings" className={navClass}>
            <SettingsIcon size={17} />
            <span>Settings</span>
          </NavLink>
        </nav>

        <div
          className="mt-4 pt-4 space-y-3"
          style={{ borderTop: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                isConnected ? 'bg-emerald-400 pulse-dot' : 'bg-gray-500'
              }`}
              style={{
                boxShadow: isConnected
                  ? '0 0 12px rgba(16, 185, 129, 0.6)'
                  : 'none'
              }}
            />
            <span className={isConnected ? 'text-emerald-300' : 'text-gray-500'}>
              {isConnected ? 'Realtime connected' : 'Offline'}
            </span>
          </div>

          {user && (
            <div className="flex items-center gap-2.5 px-1">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-slate-900"
                style={{
                  background: 'linear-gradient(135deg, #67e8f9 0%, #c084fc 100%)'
                }}
              >
                {(user.email || '?').slice(0, 2).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs text-gray-200 truncate">{user.email}</div>
                <div className="text-[10px] text-gray-500 capitalize">{user.role || 'analyst'}</div>
              </div>
            </div>
          )}

          <button
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-400 hover:text-rose-300 hover:bg-rose-500/5 transition-colors"
          >
            <LogOut size={15} />
            Log out
          </button>
        </div>
      </aside>

      <main className="ml-64 p-8 min-h-screen">{children}</main>
    </div>
  );
}
