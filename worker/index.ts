import type { ClientToServerMessage, ServerToClientMessage } from '../src/engine/onlineTypes';
import { OnlineRoomManager, type ClientPeer } from '../server/roomManager';

interface CfWebSocket {
  accept(): void;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}

interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

declare const WebSocketPair: {
  new (): CfWebSocketPair;
};

interface DurableObjectIdLike {
  toString(): string;
}

interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsFetcherLike;
  GAME_LOBBY: DurableObjectNamespaceLike;
}

export class GameLobby {
  private readonly roomManager = new OnlineRoomManager(620);
  private readonly startedAt = Date.now();
  private lastCleanupAt = Date.now();

  private maybeCleanup(): void {
    const now = Date.now();
    if (now - this.lastCleanupAt > 60_000) {
      this.lastCleanupAt = now;
      this.roomManager.cleanupIdleRooms();
    }
  }

  async fetch(request: Request): Promise<Response> {
    this.maybeCleanup();
    const url = new URL(request.url);

    if (url.pathname.startsWith('/health')) {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'joker-mahjong-online',
          runtime: 'cloudflare-workers-do',
          rooms: this.roomManager.getRoomCount(),
          uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      server.accept();

      let closed = false;
      const peer: ClientPeer = {
        id: globalThis.crypto.randomUUID(),
        send: (msg: ServerToClientMessage) => {
          if (closed) return;
          try {
            server.send(JSON.stringify(msg));
          } catch {
            closed = true;
          }
        },
      };

      const handleDisconnect = () => {
        if (closed) return;
        closed = true;
        this.roomManager.leaveRoom(peer, true);
      };

      server.addEventListener('message', (event) => {
        let msg: ClientToServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ClientToServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'ping':
            peer.send({ type: 'pong' });
            this.maybeCleanup();
            break;
          case 'create_room':
            this.roomManager.createRoom(peer, msg);
            break;
          case 'join_room':
            this.roomManager.joinRoom(peer, msg);
            break;
          case 'update_room_config':
            this.roomManager.updateRoomConfig(peer, msg);
            break;
          case 'start_match':
            this.roomManager.startMatch(peer, msg.fillEmptyWithBots ?? true);
            break;
          case 'leave_room':
            this.roomManager.leaveRoom(peer, true);
            break;
          case 'game_action':
            this.roomManager.handleGameAction(peer, msg.payload);
            break;
          default:
            break;
        }
      });

      server.addEventListener('close', handleDisconnect);
      server.addEventListener('error', handleDisconnect);

      return new Response(null, {
        status: 101,
        webSocket: client,
      } as ResponseInit & { webSocket: CfWebSocket });
    }

    return new Response('Not Found', { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws' || url.pathname.startsWith('/health')) {
      const lobbyId = env.GAME_LOBBY.idFromName('global-lobby-v1');
      const stub = env.GAME_LOBBY.get(lobbyId);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
