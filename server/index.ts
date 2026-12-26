import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientToServerMessage, ServerToClientMessage } from '../src/engine/onlineTypes';
import { OnlineRoomManager, type ClientPeer } from './roomManager';

const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '0.0.0.0';
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const roomManager = new OnlineRoomManager(620);
const startTime = Date.now();

function resolveSafeDistFile(urlPath: string): string | null {
  const cleanPath = decodeURIComponent(urlPath.split('?')[0] || '/');
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, rel);
  if (!candidate.startsWith(DIST_DIR)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  // SPA 回退到 index.html（非静态资源路径）
  if (!path.extname(rel)) {
    const fallback = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(fallback)) return fallback;
  }
  return null;
}

const server = http.createServer((req, res) => {
  const reqUrl = req.url || '/';

  if (reqUrl.startsWith('/health')) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'joker-mahjong-online',
        rooms: roomManager.getRoomCount(),
        uptimeSec: Math.round((Date.now() - startTime) / 1000),
      })
    );
    return;
  }

  const filePath = resolveSafeDistFile(reqUrl);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const cacheHeader =
    ext === '.ogg' || ext === '.png' || ext === '.svg' || ext === '.woff2'
      ? 'public, max-age=86400'
      : 'no-store';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheHeader,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

interface AliveSocket extends WebSocket {
  isAlive?: boolean;
}

wss.on('connection', (rawWs) => {
  const ws = rawWs as AliveSocket;
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  const peer: ClientPeer = {
    id: crypto.randomUUID(),
    send: (msg: ServerToClientMessage) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    },
  };

  ws.on('message', (data) => {
    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(String(data)) as ClientToServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'ping':
        peer.send({ type: 'pong' });
        break;
      case 'create_room':
        roomManager.createRoom(peer, msg);
        break;
      case 'join_room':
        roomManager.joinRoom(peer, msg);
        break;
      case 'update_room_config':
        roomManager.updateRoomConfig(peer, msg);
        break;
      case 'start_match':
        roomManager.startMatch(peer, msg.fillEmptyWithBots ?? true);
        break;
      case 'leave_room':
        roomManager.leaveRoom(peer, true);
        break;
      case 'game_action':
        roomManager.handleGameAction(peer, msg.payload);
        break;
      default:
        break;
    }
  });

  ws.on('close', () => {
    roomManager.leaveRoom(peer, true);
  });
});

// 25 秒心跳保活（防止云端反向代理断开空闲 WebSocket）+ 定期回收无人空房间
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    const s = client as AliveSocket;
    if (s.isAlive === false) {
      s.terminate();
      continue;
    }
    s.isAlive = false;
    s.ping();
  }
  roomManager.cleanupIdleRooms();
}, 25000);

wss.on('close', () => {
  clearInterval(heartbeat);
});

server.listen(PORT, HOST, () => {
  console.log(`[Joker Mahjong Online] HTTP + WebSocket(/ws) listening on http://${HOST}:${PORT}`);
  console.log(`[Joker Mahjong Online] Serving static assets from ${DIST_DIR}`);
});
