import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';

export interface IncomingAlert {
  alert: any;
  token: { id: string; name: string; fileType: string; deployedDept?: string | null };
}

export function useSocket() {
  const [isConnected, setIsConnected] = useState(false);
  const [latestAlert, setLatestAlert] = useState<IncomingAlert | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('decoydna_token');
    if (!token) return;

    const envUrl = (import.meta as any).env?.VITE_SOCKET_URL;
    let url = envUrl as string | undefined;
    if (!url && typeof window !== 'undefined' && window.location) {
      const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
      url = `${proto}//${window.location.hostname}:3001`;
    }
    if (!url) url = 'http://localhost:3001';
    const socket = io(url, {
      auth: { token },
      transports: ['websocket', 'polling']
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('Socket connected');
      setIsConnected(true);
    });
    socket.on('disconnect', () => setIsConnected(false));
    socket.on('connect_error', (err) => {
      console.error('Socket connect_error:', err.message);
      setIsConnected(false);
    });
    socket.on('new_alert', (data: IncomingAlert) => {
      setLatestAlert(data);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  return { latestAlert, isConnected };
}
