import crypto from 'node:crypto';
import type {
  AiPersonality,
  GameComplexity,
  MahjongTableState,
  SeatConfig,
  SeatIndex,
  SeatState,
  TableShopItem,
  Tile,
} from '../src/engine/types';
import type {
  OnlineGameAction,
  OnlineRoomSnapshot,
  OnlineSeatSlot,
  OnlineSoundEvent,
  ServerToClientMessage,
} from '../src/engine/onlineTypes';
import {
  BASE_REROLL_COST,
  buyTableShopItem,
  createInitialTableState,
  getSeatSelfActions,
  playerDeclareSelfKan,
  playerDeclareTsumo,
  playerDiscardTile,
  playerRespondClaim,
  playerToggleSwapMode,
  playerUseSwapSkill,
  playerUseTargetedSwap,
  rerollTableShop,
  sellPlayerTalisman,
  startNextHand,
  stepAiTurn,
} from '../src/engine/table';
import { getComplexityPreset } from '../src/engine/complexity';
import { TALISMAN_CATALOG } from '../src/engine/talismans';
import { generateTableShopItems } from '../src/engine/tableShop';

const BOT_DEFAULTS: { name: string; avatar: string; personality: AiPersonality }[] = [
  { name: '白露', avatar: '🦉', personality: 'balanced' },
  { name: '林岚', avatar: '🦊', personality: 'balanced' },
  { name: '铁柱', avatar: '🐻', personality: 'triplet' },
  { name: '青璃', avatar: '🐱', personality: 'flush' },
];

export interface ClientPeer {
  id: string;
  send: (msg: ServerToClientMessage) => void;
}

interface HumanSeatSession {
  seat: SeatIndex;
  token: string;
  name: string;
  avatar: string;
  peer: ClientPeer | null;
}

interface PerSeatShopState {
  items: TableShopItem[];
  rerollCost: number;
}

interface RoomRecord {
  code: string;
  hostSeat: SeatIndex;
  complexity: GameComplexity;
  targetHumans: 2 | 3 | 4;
  status: 'waiting' | 'playing' | 'ended';
  humans: Map<SeatIndex, HumanSeatSession>;
  state: MahjongTableState | null;
  settlementReady: Set<SeatIndex>;
  shopReady: Set<SeatIndex>;
  seatShops: Map<SeatIndex, PerSeatShopState>;
  aiTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

function makeHiddenTile(id: string): Tile {
  return {
    id,
    suit: 'z',
    value: 7,
    material: 'normal',
  };
}

/**
 * 防作弊视角脱敏：
 * - 牌局进行中：只保留 viewerSeat 自己的真实暗牌；其他 3 家暗牌与他家暗杠全部脱敏，且仅在轮到自己响应时下发 pendingClaims
 * - 并行商店中：下发 viewerSeat 专属货架与刷新费用，让多位真人同时逛商店互不阻塞
 * - 结算/终局：公开完整胡牌手牌与算分连击，让全桌共同目击炸弹/王炸特效
 */
export function sanitizeStateForSeat(
  state: MahjongTableState,
  viewerSeat: SeatIndex,
  seatShop?: PerSeatShopState
): MahjongTableState {
  const revealAll = state.phase === 'hand_settlement' || state.phase === 'match_end';

  const sanitizedSeats = state.seats.map((s) => {
    if (revealAll || s.seat === viewerSeat) {
      return s;
    }
    return {
      ...s,
      hand: s.hand.map((_, i) => makeHiddenTile(`hidden_${s.seat}_h_${i}`)),
      drawnTile: s.drawnTile ? makeHiddenTile(`hidden_${s.seat}_d`) : null,
      openMelds: s.openMelds.map((om) =>
        om.type === 'ankan'
          ? {
              ...om,
              tiles: om.tiles.map((_, i) => makeHiddenTile(`hidden_${s.seat}_k_${om.id}_${i}`)),
            }
          : om
      ),
    };
  }) as [SeatState, SeatState, SeatState, SeatState];

  const isClaimForMe = state.phase === 'claim_prompt' && state.claimSeat === viewerSeat;

  if (state.phase === 'shop') {
    return {
      ...state,
      seats: sanitizedSeats,
      activeHumanSeat: viewerSeat,
      handoffToSeat: null,
      humanShopQueue: [],
      shopSeat: viewerSeat,
      gold: sanitizedSeats[viewerSeat].gold,
      shopItems: seatShop?.items ?? [],
      shopRerollCost: seatShop?.rerollCost ?? BASE_REROLL_COST,
      pendingClaims: [],
      claimSeat: null,
      wall: state.wall.map((_, i) => makeHiddenTile(`w_${i}`)),
    };
  }

  return {
    ...state,
    seats: sanitizedSeats,
    activeHumanSeat: viewerSeat,
    handoffToSeat: null,
    gold: sanitizedSeats[viewerSeat].gold,
    pendingClaims: isClaimForMe ? state.pendingClaims : [],
    claimSeat: state.claimSeat,
    wall: revealAll ? [] : state.wall.map((_, i) => makeHiddenTile(`w_${i}`)),
  };
}

export class OnlineRoomManager {
  private rooms = new Map<string, RoomRecord>();
  private peerToRoom = new Map<string, { code: string; seat: SeatIndex }>();
  private aiStepDelayMs: number;

  constructor(aiStepDelayMs = 620) {
    this.aiStepDelayMs = aiStepDelayMs;
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  private generateCode(): string {
    for (let i = 0; i < 40; i++) {
      const code = String(1000 + Math.floor(Math.random() * 9000));
      if (!this.rooms.has(code)) return code;
    }
    return String(10000 + Math.floor(Math.random() * 89999));
  }

  private cleanName(raw: string, fallback: string): string {
    const t = String(raw || '').trim().slice(0, 12);
    return t || fallback;
  }

  private buildSnapshot(room: RoomRecord, yourSeat: SeatIndex): OnlineRoomSnapshot {
    const seats: OnlineSeatSlot[] = ([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
      const h = room.humans.get(seat);
      const isHumanSlot = seat < room.targetHumans || Boolean(h);
      if (h) {
        return {
          seat,
          isHumanSlot: true,
          occupied: true,
          connected: Boolean(h.peer),
          name: h.name,
          avatar: h.avatar,
          personality: 'balanced',
          isHost: seat === room.hostSeat,
        };
      }
      const bot = BOT_DEFAULTS[seat];
      return {
        seat,
        isHumanSlot,
        occupied: !isHumanSlot,
        connected: !isHumanSlot,
        name: isHumanSlot ? `等待好友入座 (${seat + 1}号位)` : `${bot.name} (AI)`,
        avatar: isHumanSlot ? '🪑' : bot.avatar,
        personality: bot.personality,
        isHost: false,
      };
    });

    return {
      code: room.code,
      hostSeat: room.hostSeat,
      complexity: room.complexity,
      targetHumans: room.targetHumans,
      status: room.status,
      seats,
      yourSeat,
      settlementReadySeats: Array.from(room.settlementReady),
      shopReadySeats: Array.from(room.shopReady),
    };
  }

  private broadcastRoom(
    room: RoomRecord,
    soundEvent?: OnlineSoundEvent,
    soundActorSeat?: SeatIndex
  ): void {
    room.lastActivityAt = Date.now();
    for (const [seat, session] of room.humans.entries()) {
      if (!session.peer) continue;
      const sanitized = room.state
        ? sanitizeStateForSeat(room.state, seat, room.seatShops.get(seat))
        : null;
      session.peer.send({
        type: 'room_state',
        room: this.buildSnapshot(room, seat),
        state: sanitized,
        soundEvent,
        soundActorSeat,
      });
    }
  }

  private clearAiTimer(room: RoomRecord): void {
    if (room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
  }

  private scheduleAiIfNeeded(room: RoomRecord): void {
    this.clearAiTimer(room);
    if (!room.state || room.status !== 'playing') return;
    if (room.state.phase !== 'ai_thinking') return;

    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (!room.state || room.state.phase !== 'ai_thinking') return;
      const prev = room.state;
      const actorSeat = prev.currentSeat;
      const next = stepAiTurn(prev);
      room.state = { ...next, handoffToSeat: null };

      let soundEvent: OnlineSoundEvent = 'tile_other';
      if (next.callBanner && next.callBanner.timestamp !== prev.callBanner?.timestamp) {
        soundEvent = next.callBanner.tone;
      }
      if (room.state.phase === 'hand_settlement') {
        room.settlementReady.clear();
      }
      this.broadcastRoom(room, soundEvent, actorSeat);
      this.scheduleAiIfNeeded(room);
    }, this.aiStepDelayMs);
  }

  public createRoom(
    peer: ClientPeer,
    opts: { name: string; avatar: string; complexity: GameComplexity; targetHumans: 2 | 3 | 4 }
  ): void {
    this.leaveRoom(peer);
    const code = this.generateCode();
    const token = crypto.randomUUID();
    const targetHumans: 2 | 3 | 4 =
      opts.targetHumans === 3 || opts.targetHumans === 4 ? opts.targetHumans : 2;
    const complexity: GameComplexity =
      opts.complexity === 'lite' || opts.complexity === 'full' ? opts.complexity : 'standard';

    const hostSession: HumanSeatSession = {
      seat: 0,
      token,
      name: this.cleanName(opts.name, '房主'),
      avatar: opts.avatar || '🐼',
      peer,
    };

    const room: RoomRecord = {
      code,
      hostSeat: 0,
      complexity,
      targetHumans,
      status: 'waiting',
      humans: new Map([[0, hostSession]]),
      state: null,
      settlementReady: new Set(),
      shopReady: new Set(),
      seatShops: new Map(),
      aiTimer: null,
      lastActivityAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.peerToRoom.set(peer.id, { code, seat: 0 });

    peer.send({
      type: 'room_joined',
      room: this.buildSnapshot(room, 0),
      token,
      yourSeat: 0,
      state: null,
    });
  }

  public joinRoom(
    peer: ClientPeer,
    opts: { code: string; name: string; avatar: string; token?: string }
  ): void {
    const code = String(opts.code || '').trim();
    const room = this.rooms.get(code);
    if (!room) {
      peer.send({ type: 'room_error', message: `未找到房间号「${code}」，请核对后重试` });
      return;
    }

    // 1. 优先尝试按 token 断线重连回原座位（支持对局中无缝重连！）
    if (opts.token) {
      for (const [seat, session] of room.humans.entries()) {
        if (session.token === opts.token) {
          this.leaveRoom(peer, false);
          session.peer = peer;
          this.peerToRoom.set(peer.id, { code, seat });
          const sanitized = room.state
            ? sanitizeStateForSeat(room.state, seat, room.seatShops.get(seat))
            : null;
          peer.send({
            type: 'room_joined',
            room: this.buildSnapshot(room, seat),
            token: session.token,
            yourSeat: seat,
            state: sanitized,
          });
          this.broadcastRoom(room);
          return;
        }
      }
    }

    if (room.status !== 'waiting') {
      peer.send({ type: 'room_error', message: '该房间已经开局，无法中途加入新玩家' });
      return;
    }

    // 2. 分配第一个空闲真人座位
    let openSeat: SeatIndex | null = null;
    for (let s = 0; s < room.targetHumans; s++) {
      const idx = s as SeatIndex;
      if (!room.humans.has(idx)) {
        openSeat = idx;
        break;
      }
    }
    if (openSeat === null) {
      peer.send({ type: 'room_error', message: `房间已满（${room.targetHumans} 名真人已全部就座）` });
      return;
    }

    this.leaveRoom(peer);
    const token = crypto.randomUUID();
    const session: HumanSeatSession = {
      seat: openSeat,
      token,
      name: this.cleanName(opts.name, `玩家 ${openSeat + 1}`),
      avatar: opts.avatar || ['🐼', '🐯', '🐰', '🐸'][openSeat],
      peer,
    };
    room.humans.set(openSeat, session);
    this.peerToRoom.set(peer.id, { code, seat: openSeat });

    peer.send({
      type: 'room_joined',
      room: this.buildSnapshot(room, openSeat),
      token,
      yourSeat: openSeat,
      state: null,
    });
    this.broadcastRoom(room);
  }

  public updateRoomConfig(
    peer: ClientPeer,
    opts: { complexity?: GameComplexity; targetHumans?: 2 | 3 | 4 }
  ): void {
    const ref = this.peerToRoom.get(peer.id);
    if (!ref) return;
    const room = this.rooms.get(ref.code);
    if (!room || room.status !== 'waiting' || ref.seat !== room.hostSeat) return;

    if (opts.complexity === 'lite' || opts.complexity === 'standard' || opts.complexity === 'full') {
      room.complexity = opts.complexity;
    }
    if (opts.targetHumans === 2 || opts.targetHumans === 3 || opts.targetHumans === 4) {
      const maxOccupied = Math.max(...Array.from(room.humans.keys()));
      if (opts.targetHumans > maxOccupied) {
        room.targetHumans = opts.targetHumans;
      }
    }
    this.broadcastRoom(room);
  }

  public startMatch(peer: ClientPeer, fillEmptyWithBots = true): void {
    const ref = this.peerToRoom.get(peer.id);
    if (!ref) return;
    const room = this.rooms.get(ref.code);
    if (!room || ref.seat !== room.hostSeat) return;

    if (!fillEmptyWithBots && room.humans.size < room.targetHumans) {
      peer.send({
        type: 'room_error',
        message: `当前仅 ${room.humans.size}/${room.targetHumans} 位真人就座，可等待好友或选择空位补人机开局`,
      });
      return;
    }

    const configs: SeatConfig[] = ([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
      const h = room.humans.get(seat);
      if (h) {
        return {
          seat,
          controller: 'human',
          name: h.name,
          avatar: h.avatar,
          personality: 'balanced',
        };
      }
      const bot = BOT_DEFAULTS[seat];
      return {
        seat,
        controller: 'bot',
        name: bot.name,
        avatar: bot.avatar,
        personality: bot.personality,
      };
    });

    const initial = createInitialTableState(configs, room.complexity);
    room.state = { ...initial, handoffToSeat: null };
    room.status = 'playing';
    room.settlementReady.clear();
    room.shopReady.clear();
    room.seatShops.clear();

    this.broadcastRoom(room, 'shuffle', 0);
    this.scheduleAiIfNeeded(room);
  }

  private enterParallelShopOrMatchEnd(room: RoomRecord): void {
    if (!room.state) return;
    const state = room.state;
    const someoneBusted = state.seats.some((s) => s.points < 0);
    if (state.handNumber >= state.maxHands || someoneBusted) {
      const ranked = state.seats.slice().sort((a, b) => b.points - a.points);
      room.state = {
        ...state,
        phase: 'match_end',
        matchWinnerSeat: ranked[0].seat,
        handoffToSeat: null,
      };
      room.status = 'ended';
      this.broadcastRoom(room, 'win', ranked[0].seat);
      return;
    }

    // AI 用各自金币自动选购护身符
    const allowedPool = new Set(getComplexityPreset(state.complexity).talismanPoolIds);
    const nextSeats = state.seats.map((s) => {
      if (s.controller === 'human' || s.talismans.length >= state.maxTalismans) return s;
      const owned = new Set(s.talismans.map((t) => t.id));
      const affordable = TALISMAN_CATALOG.filter((t) => {
        if (!allowedPool.has(t.id)) return false;
        if (owned.has(t.id)) return false;
        if (t.price > s.gold) return false;
        if (state.handNumber === 1 && t.rarity === 'legendary') return false;
        return true;
      });
      if (affordable.length === 0) return s;
      const pick = affordable[Math.floor(Math.random() * affordable.length)];
      return {
        ...s,
        gold: s.gold - pick.price,
        talismans: [...s.talismans, pick],
      };
    }) as [SeatState, SeatState, SeatState, SeatState];

    // 为每位真人并行生成独立商店货架
    room.seatShops.clear();
    room.shopReady.clear();
    for (const [seat] of room.humans.entries()) {
      const sObj = nextSeats[seat];
      room.seatShops.set(seat, {
        items: generateTableShopItems(
          sObj.talismans.map((t) => t.id),
          state.handNumber,
          Boolean(sObj.startWildBlessing),
          Math.random,
          state.complexity
        ),
        rerollCost: BASE_REROLL_COST,
      });
    }

    room.state = {
      ...state,
      seats: nextSeats,
      phase: 'shop',
      handoffToSeat: null,
      humanShopQueue: [],
    };
    this.broadcastRoom(room, 'coin');
  }

  public handleGameAction(peer: ClientPeer, payload: OnlineGameAction): void {
    const ref = this.peerToRoom.get(peer.id);
    if (!ref) return;
    const room = this.rooms.get(ref.code);
    if (!room || !room.state) return;
    const seat = ref.seat;
    const state = room.state;

    // 终局重开（仅房主）
    if (payload.action === 'rematch') {
      if (seat === room.hostSeat) {
        this.startMatch(peer, true);
      }
      return;
    }

    // 1. 结算阶段确认
    if (payload.action === 'settlement_ready') {
      if (state.phase !== 'hand_settlement') return;
      room.settlementReady.add(seat);
      const onlineHumans = Array.from(room.humans.values()).filter((h) => h.peer !== null);
      const allReady = onlineHumans.every((h) => room.settlementReady.has(h.seat));
      if (allReady) {
        room.settlementReady.clear();
        this.enterParallelShopOrMatchEnd(room);
      } else {
        this.broadcastRoom(room);
      }
      return;
    }

    // 2. 并行神秘雀摊操作
    if (state.phase === 'shop') {
      const myShop = room.seatShops.get(seat);
      if (!myShop) return;

      if (payload.action === 'shop_buy') {
        const proxy: MahjongTableState = {
          ...state,
          shopSeat: seat,
          shopItems: myShop.items,
          shopRerollCost: myShop.rerollCost,
        };
        const updated = buyTableShopItem(proxy, payload.itemId);
        myShop.items = updated.shopItems;
        room.state = {
          ...updated,
          handoffToSeat: null,
          humanShopQueue: [],
        };
        this.broadcastRoom(room, 'coin', seat);
        return;
      }

      if (payload.action === 'shop_reroll') {
        const proxy: MahjongTableState = {
          ...state,
          shopSeat: seat,
          shopItems: myShop.items,
          shopRerollCost: myShop.rerollCost,
        };
        const updated = rerollTableShop(proxy);
        myShop.items = updated.shopItems;
        myShop.rerollCost = updated.shopRerollCost;
        room.state = {
          ...updated,
          handoffToSeat: null,
          humanShopQueue: [],
        };
        this.broadcastRoom(room, 'shuffle', seat);
        return;
      }

      if (payload.action === 'shop_sell') {
        const proxy: MahjongTableState = { ...state, shopSeat: seat };
        const updated = sellPlayerTalisman(proxy, payload.talismanId);
        room.state = { ...updated, handoffToSeat: null, humanShopQueue: [] };
        this.broadcastRoom(room, 'coin', seat);
        return;
      }

      if (payload.action === 'shop_ready') {
        room.shopReady.add(seat);
        const onlineHumans = Array.from(room.humans.values()).filter((h) => h.peer !== null);
        const allReady = onlineHumans.every((h) => room.shopReady.has(h.seat));
        if (allReady) {
          room.shopReady.clear();
          room.seatShops.clear();
          const next = startNextHand(state);
          room.state = { ...next, handoffToSeat: null };
          this.broadcastRoom(room, 'shuffle', next.dealerSeat);
          this.scheduleAiIfNeeded(room);
        } else {
          this.broadcastRoom(room);
        }
        return;
      }
      return;
    }

    // 3. 吃/碰/明杠/荣和响应阶段（仅允许 claimSeat 操作）
    if (payload.action === 'claim') {
      if (state.phase !== 'claim_prompt' || state.claimSeat !== seat) return;
      if (payload.pass) {
        const next = playerRespondClaim(state, 'pass');
        room.state = { ...next, handoffToSeat: null };
        this.broadcastRoom(room);
        this.scheduleAiIfNeeded(room);
        return;
      }
      const opt = state.pendingClaims.find((c) => c.id === payload.claimId);
      if (!opt) return;
      const soundEv: OnlineSoundEvent =
        opt.type === 'ron' ? 'win' : opt.type === 'minkan' ? 'kan' : opt.type;
      const next = playerRespondClaim(state, opt);
      room.state = { ...next, handoffToSeat: null };
      if (room.state.phase === 'hand_settlement') room.settlementReady.clear();
      this.broadcastRoom(room, soundEv, seat);
      this.scheduleAiIfNeeded(room);
      return;
    }

    // 4. 轮到自己出牌阶段（严格校验 currentSeat === seat）
    if (state.phase !== 'player_turn' || state.currentSeat !== seat) return;

    if (payload.action === 'discard') {
      const next = playerDiscardTile(state, payload.tileId);
      room.state = { ...next, handoffToSeat: null };
      let soundEv: OnlineSoundEvent = 'tile_self';
      if (next.callBanner && next.callBanner.timestamp !== state.callBanner?.timestamp) {
        soundEv = next.callBanner.tone;
      }
      if (room.state.phase === 'hand_settlement') room.settlementReady.clear();
      this.broadcastRoom(room, soundEv, seat);
      this.scheduleAiIfNeeded(room);
      return;
    }

    if (payload.action === 'tsumo') {
      const next = playerDeclareTsumo(state);
      room.state = { ...next, handoffToSeat: null };
      if (room.state.phase === 'hand_settlement') room.settlementReady.clear();
      this.broadcastRoom(room, 'win', seat);
      return;
    }

    if (payload.action === 'self_kan') {
      const selfActs = getSeatSelfActions(state.seats[seat]);
      const kan = selfActs.kans.find((k) => k.id === payload.kanId);
      if (!kan) return;
      const next = playerDeclareSelfKan(state, kan);
      room.state = { ...next, handoffToSeat: null };
      this.broadcastRoom(room, 'kan', seat);
      this.scheduleAiIfNeeded(room);
      return;
    }

    if (payload.action === 'toggle_swap') {
      room.state = { ...playerToggleSwapMode(state), handoffToSeat: null };
      this.broadcastRoom(room);
      return;
    }

    if (payload.action === 'swap') {
      room.state = { ...playerUseSwapSkill(state, payload.tileId), handoffToSeat: null };
      this.broadcastRoom(room, 'skill', seat);
      return;
    }

    if (payload.action === 'targeted_swap') {
      room.state = {
        ...playerUseTargetedSwap(state, payload.tileId, payload.targetSuit),
        handoffToSeat: null,
      };
      this.broadcastRoom(room, 'skill', seat);
    }
  }

  public leaveRoom(peer: ClientPeer, notifyRemaining = true): void {
    const ref = this.peerToRoom.get(peer.id);
    if (!ref) return;
    this.peerToRoom.delete(peer.id);
    const room = this.rooms.get(ref.code);
    if (!room) return;

    const session = room.humans.get(ref.seat);
    if (session && session.peer?.id === peer.id) {
      if (room.status === 'waiting') {
        room.humans.delete(ref.seat);
        if (room.humans.size === 0) {
          this.clearAiTimer(room);
          this.rooms.delete(room.code);
          return;
        }
        // 房主退出等待房时自动转移房主给下一位在座真人
        if (ref.seat === room.hostSeat) {
          room.hostSeat = Array.from(room.humans.keys())[0];
        }
      } else {
        // 对局中掉线保留 token 供随时重连
        session.peer = null;
      }
      if (notifyRemaining) {
        this.broadcastRoom(room);
      }
    }
  }

  public cleanupIdleRooms(maxIdleMs = 30 * 60 * 1000): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyOnline = Array.from(room.humans.values()).some((h) => h.peer !== null);
      if (!anyOnline && now - room.lastActivityAt > maxIdleMs) {
        this.clearAiTimer(room);
        this.rooms.delete(code);
      }
    }
  }
}
