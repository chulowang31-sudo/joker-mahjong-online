import type {
  AiPersonality,
  GameComplexity,
  MahjongTableState,
  SeatIndex,
} from './types';

export type OnlineSoundEvent =
  | 'tile_self'
  | 'tile_other'
  | 'shuffle'
  | 'coin'
  | 'chi'
  | 'pon'
  | 'kan'
  | 'win'
  | 'skill';

export interface OnlineSeatSlot {
  seat: SeatIndex;
  isHumanSlot: boolean;
  occupied: boolean;
  connected: boolean;
  name: string;
  avatar: string;
  personality: AiPersonality;
  isHost: boolean;
}

export interface OnlineRoomSnapshot {
  code: string;
  hostSeat: SeatIndex;
  complexity: GameComplexity;
  targetHumans: 2 | 3 | 4;
  status: 'waiting' | 'playing' | 'ended';
  seats: OnlineSeatSlot[];
  yourSeat: SeatIndex;
  settlementReadySeats: SeatIndex[];
  shopReadySeats: SeatIndex[];
}

export type OnlineGameAction =
  | { action: 'discard'; tileId: string }
  | { action: 'claim'; claimId?: string; pass?: boolean }
  | { action: 'tsumo' }
  | { action: 'self_kan'; kanId: string }
  | { action: 'toggle_swap' }
  | { action: 'swap'; tileId: string }
  | { action: 'targeted_swap'; tileId: string; targetSuit: 'm' | 'p' | 's' }
  | { action: 'settlement_ready' }
  | { action: 'shop_buy'; itemId: string }
  | { action: 'shop_reroll' }
  | { action: 'shop_sell'; talismanId: string }
  | { action: 'shop_ready' }
  | { action: 'rematch' };

export type ClientToServerMessage =
  | {
      type: 'create_room';
      name: string;
      avatar: string;
      complexity: GameComplexity;
      targetHumans: 2 | 3 | 4;
    }
  | {
      type: 'join_room';
      code: string;
      name: string;
      avatar: string;
      token?: string;
    }
  | {
      type: 'update_room_config';
      complexity?: GameComplexity;
      targetHumans?: 2 | 3 | 4;
    }
  | {
      type: 'start_match';
      fillEmptyWithBots?: boolean;
    }
  | {
      type: 'leave_room';
    }
  | {
      type: 'game_action';
      payload: OnlineGameAction;
    }
  | {
      type: 'ping';
    };

export type ServerToClientMessage =
  | {
      type: 'room_joined';
      room: OnlineRoomSnapshot;
      token: string;
      yourSeat: SeatIndex;
      state: MahjongTableState | null;
    }
  | {
      type: 'room_state';
      room: OnlineRoomSnapshot;
      state: MahjongTableState | null;
      soundEvent?: OnlineSoundEvent;
      soundActorSeat?: SeatIndex;
    }
  | {
      type: 'room_error';
      message: string;
    }
  | {
      type: 'room_closed';
      reason: string;
    }
  | {
      type: 'pong';
    };
