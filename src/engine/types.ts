export type Suit = 'm' | 'p' | 's' | 'z';

export type GameComplexity = 'lite' | 'standard' | 'full';

export type TileMaterial = 'normal' | 'red' | 'gold' | 'glass' | 'steel' | 'wild';

export interface Tile {
  id: string;
  suit: Suit;
  value: number; // m/p/s: 1..9, z: 1..7 (东/南/西/北/中/发/白)
  material: TileMaterial;
  locked?: boolean;
}

export type SeatIndex = 0 | 1 | 2 | 3; // 逆时针：0->1->2->3->0

export type SeatController = 'human' | 'bot';

export interface SeatConfig {
  seat: SeatIndex;
  controller: SeatController;
  name: string;
  avatar: string;
  personality: AiPersonality;
  modelTag?: string;
}

export type OpenMeldType = 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan';

export interface OpenMeld {
  id: string;
  type: OpenMeldType;
  tiles: Tile[];
  baseKind: number;
  fromSeat?: SeatIndex;
}

export interface Meld {
  type: 'sequence' | 'triplet' | 'pair';
  tiles: Tile[];
  baseKind: number;
  isWildPair?: boolean;
  isOpen?: boolean;
}

export interface HandStructure {
  isWin: boolean;
  winType: 'standard' | 'seven_pairs' | 'none';
  melds: Meld[];
  looseTiles: Tile[];
}

export type YakuId =
  | 'scatter_hand'
  | 'pinghu'
  | 'menzen_tsumo'
  | 'rinshan'
  | 'haitei'
  | 'tanyao'
  | 'all_sequences'
  | 'all_triplets'
  | 'seven_pairs'
  | 'dragon_triplet'
  | 'half_flush'
  | 'pure_straight'
  | 'full_flush'
  | 'big_three_dragons'
  | 'all_honors';

export interface YakuDef {
  id: YakuId;
  name: string;
  desc: string;
  baseChips: number;
  baseMult: number;
  levelChips: number;
  levelMult: number;
}

export type TalismanRarity = 'common' | 'rare' | 'legendary';

export interface TalismanDef {
  id: string;
  name: string;
  icon: string;
  rarity: TalismanRarity;
  price: number;
  desc: string;
  tag: string;
}

export interface ScoreStep {
  id: string;
  sourceType: 'yaku' | 'tile' | 'material' | 'talisman' | 'context';
  label: string;
  detail: string;
  deltaChips?: number;
  deltaMult?: number;
  mulMult?: number;
  deltaGold?: number;
  tileId?: string;
  talismanId?: string;
  chipsAfter: number;
  multAfter: number;
}

export interface YakuResultItem {
  id: YakuId;
  name: string;
  level: number;
  chips: number;
  mult: number;
}

export interface ScoreResult {
  structure: HandStructure;
  yakuList: YakuResultItem[];
  steps: ScoreStep[];
  baseChips: number;
  finalChips: number;
  finalMult: number;
  rawScore?: number;
  softCapNote?: string;
  totalScore: number;
  goldEarned: number;
  shatteredTileIds: string[];
}

export interface DiscardRecommendation {
  tileId: string;
  discardKind: number;
  waits: number[];
  waitCount: number;
  remainingCounts?: Record<number, number>;
  totalRemaining?: number;
}

export interface TenpaiAnalysis {
  isWin: boolean;
  discardRecommendations: DiscardRecommendation[];
  readyProgress: string;
}

export type ClaimType = 'ron' | 'pon' | 'minkan' | 'chi';

export interface ClaimOption {
  id: string;
  type: ClaimType;
  tile: Tile;
  fromSeat: SeatIndex;
  consumeIds: string[];
  comboLabel?: string;
}

export interface SelfKanOption {
  id: string;
  type: 'ankan' | 'kakan';
  kindIndex: number;
  label: string;
  tileIds: string[];
  openMeldId?: string;
}

export interface PlayerSelfActions {
  canTsumo: boolean;
  kans: SelfKanOption[];
}

export type AiPersonality = 'balanced' | 'triplet' | 'flush';

export interface SeatState {
  seat: SeatIndex;
  controller: SeatController;
  name: string;
  title: string;
  avatar: string;
  isHuman: boolean; // 兼容字段：controller === 'human'
  personality: AiPersonality;
  modelTag?: string;
  points: number;
  gold: number;
  hand: Tile[]; // 暗牌（不含刚摸的 drawnTile）
  drawnTile: Tile | null;
  openMelds: OpenMeld[];
  discards: Tile[];
  talismans: TalismanDef[];
  swapSkillLeft: number;
  freeSwapBonus?: number; // 【千手秘术】带来的每局额外免费换牌次数（座位私有）
  swapUsedThisHand?: number; // 本局已使用换牌次数
  targetedSwapUsedThisHand?: number; // 本局已使用定向换花色次数（首次享 $1 折扣）
  lostLastHand?: boolean; // 上局未胡牌（触发【绝地翻盘令】用）
  lossStreak?: number; // 连续未胡局数（用于真坐牢党分档反杀与 UI 提示）
  startWildBlessing?: boolean; // 【起手赖子契约】（座位私有）
  ponRewardedThisHand?: boolean; // 本局首次碰牌 +$1 已发放
  kanRewardedThisHand?: boolean; // 本局首次开杠 +$2 已发放
  lastThought?: string;
}

export interface CallBanner {
  seat: SeatIndex;
  text: string;
  tone: 'chi' | 'pon' | 'kan' | 'win' | 'skill';
  timestamp: number;
}

export interface HandSettlement {
  kind: 'tsumo' | 'ron' | 'draw';
  winnerSeat?: SeatIndex;
  loserSeat?: SeatIndex;
  winningTile?: Tile;
  winnerClosedTiles?: Tile[];
  winnerOpenMelds?: OpenMeld[];
  winnerTalismans?: TalismanDef[];
  scoreResult?: ScoreResult;
  pointDeltas: [number, number, number, number];
  tenpaiSeats: SeatIndex[];
  goldEarned: number;
  goldDetail: string;
  shieldNotes?: string[];
  payoutNote?: string;
}

export type TableModId =
  | 'inject_wild'
  | 'start_wild_blessing'
  | 'inject_red'
  | 'inject_gold'
  | 'inject_glass'
  | 'extra_swap_skill';

export interface TableModDef {
  id: TableModId;
  name: string;
  icon: string;
  price: number;
  desc: string;
}

export interface TableModsState {
  extraWilds: number;
  extraRed: number;
  extraGold: number;
  extraGlass: number;
  startWildBlessing: boolean;
  maxSwapSkills: number;
}

export type TableShopItem =
  | {
      id: string;
      kind: 'talisman';
      price: number;
      purchased: boolean;
      talisman: TalismanDef;
    }
  | {
      id: string;
      kind: 'mod';
      price: number;
      purchased: boolean;
      mod: TableModDef;
    }
  | {
      id: string;
      kind: 'scroll';
      price: number;
      purchased: boolean;
      yakuId: YakuId;
      name: string;
      desc: string;
    };

export type TablePhase =
  | 'player_turn'
  | 'claim_prompt'
  | 'ai_thinking'
  | 'hand_settlement'
  | 'shop'
  | 'match_end';

export interface MahjongTableState {
  complexity: GameComplexity;
  handNumber: number;
  maxHands: number;
  dealerSeat: SeatIndex;
  currentSeat: SeatIndex;
  activeHumanSeat: SeatIndex | null; // 当前视角对应的真人座位（0真人观战时为 null）
  handoffToSeat: SeatIndex | null; // 多真人切换时的防偷看交接座位
  humanShopQueue: SeatIndex[]; // 多真人局间商店排队
  shopSeat: SeatIndex; // 当前正在逛商店的座位
  claimSeat: SeatIndex | null; // claim_prompt 时需要响应的真人座位
  wall: Tile[];
  seats: [SeatState, SeatState, SeatState, SeatState];
  lastDiscard: { seat: SeatIndex; tile: Tile } | null;
  pendingClaims: ClaimOption[];
  claimSkippedSeats?: SeatIndex[];
  callBanner: CallBanner | null;
  afterKanDraw: boolean;
  pendingAiDiscard: boolean;
  aiQueueAfterPlayerPass: SeatIndex | null;
  aiPassAlreadyChecked: boolean;
  gold: number; // 同步显示当前 shopSeat / activeHumanSeat / seat 0 的金币
  maxTalismans: number;
  yakuLevels: Record<YakuId, number>;
  tableMods: TableModsState;
  settlement: HandSettlement | null;
  shopItems: TableShopItem[];
  shopRerollCost: number;
  phase: TablePhase;
  swapMode: boolean;
  actionLog: string[];
  matchWinnerSeat: SeatIndex | null;
}

export interface LegalAction {
  code: string;
  kind:
    | 'tsumo'
    | 'ron'
    | 'pon'
    | 'minkan'
    | 'chi'
    | 'ankan'
    | 'kakan'
    | 'discard'
    | 'swap'
    | 'targeted_swap'
    | 'pass';
  label: string;
  tileId?: string;
  targetSuit?: 'm' | 'p' | 's';
  claimId?: string;
  kanId?: string;
}

export interface ReplayFrame {
  step: number;
  handNumber: number;
  actorSeat: SeatIndex;
  actorName: string;
  modelTag: string;
  actionLabel: string;
  thought: string;
  decisionSource: 'llm' | 'fallback' | 'system';
  latencyMs?: number;
  state: MahjongTableState;
}

export interface AiReviewEntry {
  seat: SeatIndex;
  name: string;
  modelTag: string;
  finalPoints: number;
  funScore: number;
  mahjongFeelScore: number;
  roguelikeScore: number;
  highlight: string;
  critique: string;
  suggestion: string;
  rawText?: string;
}

export interface AiMatchReplay {
  generatedAt: string;
  title: string;
  live?: boolean;
  statusText?: string;
  handsPlayed: number;
  players: { seat: SeatIndex; name: string; avatar: string; modelTag: string; finalPoints: number }[];
  stats: {
    totalTurns: number;
    llmCalls: number;
    fallbackCalls: number;
    callsCount: { chi: number; pon: number; kan: number; swap: number; win: number; draw: number };
    handSummaries: string[];
  };
  frames: ReplayFrame[];
  reviews: AiReviewEntry[];
}
