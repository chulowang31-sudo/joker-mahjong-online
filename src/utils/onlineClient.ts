import type {
  ClientToServerMessage,
  OnlineGameAction,
  OnlineRoomSnapshot,
  OnlineSoundEvent,
  ServerToClientMessage,
} from '../engine/onlineTypes';
import type { GameComplexity, MahjongTableState, SeatIndex } from '../engine/types';

export interface OnlineClientHandlers {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onRoomJoined?: (data: {
    room: OnlineRoomSnapshot;
    token: string;
    yourSeat: SeatIndex;
    state: MahjongTableState | null;
  }) => void;
  onRoomState?: (data: {
    room: OnlineRoomSnapshot;
    state: MahjongTableState | null;
    soundEvent?: OnlineSoundEvent;
    soundActorSeat?: SeatIndex;
  }) => void;
  onError?: (message: string) => void;
  onRoomClosed?: (reason: string) => void;
}

const SESSION_KEY = 'jm_online_session_v1';

interface SavedSession {
  code: string;
  token: string;
  name: string;
  avatar: string;
}

export function getSavedOnlineSession(): SavedSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedSession;
  } catch {
    return null;
  }
}

export function clearSavedOnlineSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

function saveOnlineSession(s: SavedSession): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function resolveWsUrl(): string {
  const custom = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL;
  if (custom) return custom;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class OnlineClient {
  private ws: WebSocket | null = null;
  private handlers: OnlineClientHandlers;
  private pendingQueue: ClientToServerMessage[] = [];
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private manualClose = false;
  private lastProfile: { name: string; avatar: string } = { name: '玩家', avatar: '🐼' };

  constructor(handlers: OnlineClientHandlers) {
    this.handlers = handlers;
  }

  public setHandlers(handlers: OnlineClientHandlers) {
    this.handlers = handlers;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manualClose = false;
    this.handlers.onStatusChange?.('connecting');

    const ws = new WebSocket(resolveWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.handlers.onStatusChange?.('connected');
      while (this.pendingQueue.length > 0) {
        const msg = this.pendingQueue.shift()!;
        ws.send(JSON.stringify(msg));
      }
      this.startPing();
    };

    ws.onmessage = (ev) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      if (msg.type === 'room_joined') {
        saveOnlineSession({
          code: msg.room.code,
          token: msg.token,
          name: this.lastProfile.name,
          avatar: this.lastProfile.avatar,
        });
        this.handlers.onRoomJoined?.({
          room: msg.room,
          token: msg.token,
          yourSeat: msg.yourSeat,
          state: msg.state,
        });
      } else if (msg.type === 'room_state') {
        this.handlers.onRoomState?.({
          room: msg.room,
          state: msg.state,
          soundEvent: msg.soundEvent,
          soundActorSeat: msg.soundActorSeat,
        });
      } else if (msg.type === 'room_error') {
        this.handlers.onError?.(msg.message);
      } else if (msg.type === 'room_closed') {
        clearSavedOnlineSession();
        this.handlers.onRoomClosed?.(msg.reason);
      }
    };

    ws.onerror = () => {
      this.handlers.onError?.('无法连接到联机服务器，请确认已启动联机服务或云端地址正确');
    };

    ws.onclose = () => {
      this.stopPing();
      this.ws = null;
      this.handlers.onStatusChange?.('disconnected');
      if (!this.manualClose) {
        const saved = getSavedOnlineSession();
        if (saved) {
          this.reconnectTimer = window.setTimeout(() => {
            this.joinRoom(saved.code, saved.name, saved.avatar, saved.token);
          }, 1800);
        }
      }
    };
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping' });
    }, 22000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(msg: ClientToServerMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.pendingQueue.push(msg);
      this.connect();
    }
  }

  public createRoom(
    name: string,
    avatar: string,
    complexity: GameComplexity,
    targetHumans: 2 | 3 | 4
  ) {
    this.lastProfile = { name, avatar };
    this.send({ type: 'create_room', name, avatar, complexity, targetHumans });
  }

  public joinRoom(code: string, name: string, avatar: string, token?: string) {
    this.lastProfile = { name, avatar };
    this.send({ type: 'join_room', code, name, avatar, token });
  }

  public updateRoomConfig(opts: { complexity?: GameComplexity; targetHumans?: 2 | 3 | 4 }) {
    this.send({ type: 'update_room_config', ...opts });
  }

  public startMatch(fillEmptyWithBots = true) {
    this.send({ type: 'start_match', fillEmptyWithBots });
  }

  public sendAction(payload: OnlineGameAction) {
    this.send({ type: 'game_action', payload });
  }

  public leaveRoom() {
    this.manualClose = true;
    clearSavedOnlineSession();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' }));
      this.ws.close();
    }
    this.stopPing();
    this.ws = null;
    this.pendingQueue = [];
    this.handlers.onStatusChange?.('disconnected');
  }
}
