import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import jwt from 'jsonwebtoken';

let io: SocketIOServer | null = null;

export function initSocket(httpServer: HTTPServer): void {
  io = new SocketIOServer(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));

      const secret = process.env.JWT_SECRET || 'decoydna_super_secret';
      const decoded = jwt.verify(token, secret) as any;
      (socket as any).user = decoded;
      socket.join(decoded.orgId);
      next();
    } catch (err) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const user = (socket as any).user;
    console.log(`🔌 Socket connected: user=${user?.email} org=${user?.orgId}`);

    socket.on('disconnect', () => {
      console.log(`🔌 Socket disconnected: user=${user?.email}`);
    });
  });
}

export function emitAlert(orgId: string, data: object): void {
  if (!io) {
    console.warn('emitAlert called before initSocket');
    return;
  }
  io.to(orgId).emit('new_alert', data);
}

export function getIO(): SocketIOServer | null {
  return io;
}
