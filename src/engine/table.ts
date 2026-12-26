import type {
  AiPersonality,
  CallBanner,
  ClaimOption,
  GameComplexity,
  HandSettlement,
  LegalAction,
  MahjongTableState,
  OpenMeld,
  PlayerSelfActions,
  SeatConfig,
  SeatIndex,
  SeatState,
  SelfKanOption,
  TableModsState,
  Tile,
  TileMaterial,
} from './types';
import { formatHandTitle, getComplexityPreset } from './complexity';
import {
  analyzeTenpai,
  canWinClosed,
  canWinWithTile,
  getWaitingKinds,
} from './handEval';
import { createDefaultYakuLevels, scoreMahjongWin } from './scoring';
import { getTalismanById, TALISMAN_CATALOG } from './talismans';
import { generateTableShopItems } from './tableShop';
import { kindLabel, makeTile, shuffle, sortTiles, tileKindIndex, tileLabel } from './tiles';

export const INITIAL_POINTS = 25000;
export const MAX_HANDS = 4;
export const MAX_TALISMANS = 5;
export const INITIAL_GOLD = 8;
export const BASE_REROLL_COST = 3;

export const WIND_LABELS = ['东', '南', '西', '北'];

export const DEFAULT_SEAT_CONFIGS: SeatConfig[] = [
  { seat: 0, controller: 'human', name: '玩家 1', avatar: '🐼', personality: 'balanced' },
  { seat: 1, controller: 'bot', name: '林岚', avatar: '🦊', personality: 'balanced' },
  { seat: 2, controller: 'bot', name: '铁柱', avatar: '🐻', personality: 'triplet' },
  { seat: 3, controller: 'bot', name: '青璃', avatar: '🐱', personality: 'flush' },
];

export function createPresetSeatConfigs(humanCount: 0 | 1 | 2 | 3 | 4): SeatConfig[] {
  const humanNames = ['玩家 1', '玩家 2', '玩家 3', '玩家 4'];
  const humanAvatars = ['🐼', '🐯', '🐰', '🐸'];
  const botMeta: { name: string; avatar: string; personality: AiPersonality }[] = [
    { name: '白露', avatar: '🦉', personality: 'balanced' },
    { name: '林岚', avatar: '🦊', personality: 'balanced' },
    { name: '铁柱', avatar: '🐻', personality: 'triplet' },
    { name: '青璃', avatar: '🐱', personality: 'flush' },
  ];

  return ([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
    if (seat < humanCount) {
      return {
        seat,
        controller: 'human',
        name: humanNames[seat],
        avatar: humanAvatars[seat],
        personality: 'balanced',
      };
    }
    const b = botMeta[seat];
    return {
      seat,
      controller: 'bot',
      name: b.name,
      avatar: b.avatar,
      personality: b.personality,
    };
  });
}

function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex;
}

function getAllClosed(seat: SeatState): Tile[] {
  return seat.drawnTile ? [...seat.hand, seat.drawnTile] : seat.hand.slice();
}

function removeTilesByIds(list: Tile[], ids: readonly string[]): Tile[] {
  const set = new Set(ids);
  return list.filter((t) => !set.has(t.id));
}

function personalityTitle(seat: SeatState): string {
  if (seat.modelTag) return seat.modelTag;
  if (seat.controller === 'human') return '真人玩家';
  if (seat.personality === 'triplet') return '碰碰AI';
  if (seat.personality === 'flush') return '一色AI';
  return '顺风AI';
}

export function getHumanSeats(seats: readonly SeatState[]): SeatIndex[] {
  return seats.filter((s) => s.controller === 'human').map((s) => s.seat);
}

function buildTableWall(
  mods: TableModsState,
  rng: () => number,
  complexity: GameComplexity = 'standard'
): Tile[] {
  const preset = getComplexityPreset(complexity);
  const wall: Tile[] = [];
  for (const suit of ['m', 'p', 's'] as const) {
    for (let v = 1; v <= 9; v++) {
      for (let c = 0; c < 4; c++) {
        const mat: TileMaterial = preset.wallMaterials.redFives && v === 5 && c === 0 ? 'red' : 'normal';
        wall.push(makeTile(suit, v, mat));
      }
    }
  }
  for (let v = 1; v <= 7; v++) {
    for (let c = 0; c < 4; c++) {
      wall.push(makeTile('z', v, 'normal'));
    }
  }

  const injectMaterial = (mat: TileMaterial, count: number) => {
    if (count <= 0) return;
    const normals = shuffle(
      wall.filter((t) => t.material === 'normal'),
      rng
    );
    for (let i = 0; i < Math.min(count, normals.length); i++) {
      normals[i].material = mat;
    }
  };

  injectMaterial('wild', preset.wallMaterials.wild + mods.extraWilds);
  injectMaterial('red', mods.extraRed);
  injectMaterial('gold', preset.wallMaterials.gold + mods.extraGold);
  injectMaterial('steel', preset.wallMaterials.steel);
  injectMaterial('glass', preset.wallMaterials.glass + mods.extraGlass);

  return shuffle(wall, rng);
}

export const TARGETED_SWAP_COST_GOLD = 2;
export const TARGETED_SWAP_STD_EXTRA_COST_GOLD = 3;
export const TARGETED_SWAP_FIRST_COST_GOLD = 1;
export const TARGETED_SWAP_CHARGES = 1;

/**
 * 计算某位玩家下一次【定向换花色】的金币成本：
 * - 每局首次定向换牌享 $1 折扣（若持有【绝地翻盘令】且上局未胡，则首次 $0 免费！）
 * - 第 2 次及以后：标准档 $3（鼓励适度节制、保留摸切重心），狂欢档 $2。
 */
export function getTargetedSwapCost(seat: SeatState, complexity: GameComplexity = 'standard'): number {
  const used = seat.targetedSwapUsedThisHand ?? 0;
  if (used === 0) {
    const hasComeback = seat.talismans.some((t) => t.id === 'comeback_dice');
    if (hasComeback && (seat.lostLastHand || (seat.lossStreak ?? 0) >= 1)) return 0;
    return TARGETED_SWAP_FIRST_COST_GOLD;
  }
  return complexity === 'full' ? TARGETED_SWAP_COST_GOLD : TARGETED_SWAP_STD_EXTRA_COST_GOLD;
}

/**
 * 计算某位玩家下一次【偷天换日】的金币成本：
 * - 轻度（戴夫酒馆版）：全部免费！
 * - 标准/狂欢：每局免费次数 = 1 + (freeSwapBonus ?? 0)；超出后第 1 次 $1，之后 $2。
 */
export function getSwapSkillCost(seat: SeatState, complexity: GameComplexity = 'standard'): number {
  if (getComplexityPreset(complexity).swapFreeAll) return 0;
  const used = seat.swapUsedThisHand ?? 0;
  const freeQuota = 1 + (seat.freeSwapBonus ?? 0);
  if (used < freeQuota) return 0;
  if (used === freeQuota) return 1;
  return 2;
}

function dealHand(
  seats: [SeatState, SeatState, SeatState, SeatState],
  dealerSeat: SeatIndex,
  mods: TableModsState,
  rng: () => number,
  complexity: GameComplexity = 'standard'
): { wall: Tile[]; seats: [SeatState, SeatState, SeatState, SeatState] } {
  const wall = buildTableWall(mods, rng, complexity);

  const nextSeats = seats.map((s) => ({
    ...s,
    hand: [] as Tile[],
    drawnTile: null as Tile | null,
    openMelds: [] as OpenMeld[],
    discards: [] as Tile[],
    swapSkillLeft: mods.maxSwapSkills + (s.freeSwapBonus ?? 0),
    swapUsedThisHand: 0,
    targetedSwapUsedThisHand: 0,
    ponRewardedThisHand: false,
    kanRewardedThisHand: false,
    lastThought: undefined,
  })) as [SeatState, SeatState, SeatState, SeatState];

  for (let round = 0; round < 13; round++) {
    for (let i = 0; i < 4; i++) {
      nextSeats[i].hand.push(wall.pop()!);
    }
  }

  // 起手赖子契约（座位私有：仅给已签约该契约的座位发放！）
  for (let i = 0; i < 4; i++) {
    if (!nextSeats[i].startWildBlessing) continue;
    if (nextSeats[i].hand.some((t) => t.material === 'wild')) continue;
    const wildIdx = wall.findIndex((t) => t.material === 'wild');
    if (wildIdx >= 0) {
      const wildTile = wall.splice(wildIdx, 1)[0];
      const swapOut = nextSeats[i].hand.pop()!;
      nextSeats[i].hand.push(wildTile);
      wall.unshift(swapOut);
    }
  }

  for (let i = 0; i < 4; i++) {
    nextSeats[i].hand = sortTiles(nextSeats[i].hand);
  }

  nextSeats[dealerSeat].drawnTile = wall.pop() ?? null;
  return { wall, seats: nextSeats };
}

function pushLog(log: string[], msg: string): string[] {
  return [msg, ...log].slice(0, 14);
}

function makeBanner(seat: SeatIndex, text: string, tone: CallBanner['tone']): CallBanner {
  return { seat, text, tone, timestamp: Date.now() };
}

export function createInitialTableState(
  seatConfigsOrRng?: SeatConfig[] | (() => number),
  maybeRngOrComplexity?: (() => number) | GameComplexity,
  maybeComplexity?: GameComplexity
): MahjongTableState {
  const configs = Array.isArray(seatConfigsOrRng) ? seatConfigsOrRng : DEFAULT_SEAT_CONFIGS;
  const rng =
    typeof seatConfigsOrRng === 'function'
      ? seatConfigsOrRng
      : typeof maybeRngOrComplexity === 'function'
        ? maybeRngOrComplexity
        : Math.random;
  const complexity: GameComplexity =
    typeof maybeRngOrComplexity === 'string'
      ? maybeRngOrComplexity
      : maybeComplexity ?? 'standard';
  const preset = getComplexityPreset(complexity);

  const starterTal = getTalismanById('joker_classic');
  const mods: TableModsState = {
    extraWilds: 0,
    extraRed: 0,
    extraGold: 0,
    extraGlass: 0,
    startWildBlessing: false,
    maxSwapSkills: preset.baseSwapSkills,
  };

  const baseSeats = configs.map((cfg) => {
    const isHuman = cfg.controller === 'human';
    const seat: SeatState = {
      seat: cfg.seat,
      controller: cfg.controller,
      name: cfg.name,
      title: cfg.modelTag ?? (isHuman ? '真人玩家' : cfg.personality === 'triplet' ? '碰碰AI' : cfg.personality === 'flush' ? '一色AI' : '顺风AI'),
      avatar: cfg.avatar,
      isHuman,
      personality: cfg.personality,
      modelTag: cfg.modelTag,
      points: INITIAL_POINTS,
      gold: preset.initialGold,
      hand: [],
      drawnTile: null,
      openMelds: [],
      discards: [],
      talismans: isHuman && starterTal ? [starterTal] : [],
      swapSkillLeft: mods.maxSwapSkills,
    };
    return seat;
  }) as unknown as [SeatState, SeatState, SeatState, SeatState];

  // 第 1 局优先让第一位真人坐庄先打；若 0 真人则 seat 0 坐庄
  const humans = getHumanSeats(baseSeats);
  const dealerSeat: SeatIndex = humans.length > 0 ? humans[0] : 0;
  const dealt = dealHand(baseSeats, dealerSeat, mods, rng, complexity);
  const dealerIsHuman = dealt.seats[dealerSeat].controller === 'human';

  return {
    complexity,
    handNumber: 1,
    maxHands: preset.maxHands,
    dealerSeat,
    currentSeat: dealerSeat,
    activeHumanSeat: humans.length > 0 ? humans[0] : null,
    handoffToSeat: null,
    humanShopQueue: [],
    shopSeat: humans.length > 0 ? humans[0] : 0,
    claimSeat: null,
    wall: dealt.wall,
    seats: dealt.seats,
    lastDiscard: null,
    pendingClaims: [],
    claimSkippedSeats: [],
    callBanner: null,
    afterKanDraw: false,
    pendingAiDiscard: false,
    aiQueueAfterPlayerPass: null,
    aiPassAlreadyChecked: false,
    gold: preset.initialGold,
    maxTalismans: preset.maxTalismans,
    yakuLevels: createDefaultYakuLevels(),
    tableMods: mods,
    settlement: null,
    shopItems: [],
    shopRerollCost: BASE_REROLL_COST,
    phase: dealerIsHuman ? 'player_turn' : 'ai_thinking',
    swapMode: false,
    actionLog: [
      `${formatHandTitle(1)}开战（${preset.name}）！庄家：${dealt.seats[dealerSeat].name}（${personalityTitle(dealt.seats[dealerSeat])}）`,
    ],
    matchWinnerSeat: null,
  };
}

let meldSeq = 1;
let claimSeq = 1;

export function getSeatSelfActions(seat: SeatState): PlayerSelfActions {
  const closed = getAllClosed(seat);
  const canTsumo = canWinClosed(closed, seat.openMelds);
  const kans: SelfKanOption[] = [];

  if (seat.drawnTile) {
    const byKind = new Map<number, Tile[]>();
    for (const t of closed) {
      if (t.material === 'wild') continue;
      const k = tileKindIndex(t.suit, t.value);
      const arr = byKind.get(k) ?? [];
      arr.push(t);
      byKind.set(k, arr);
    }
    for (const [kind, tiles] of byKind.entries()) {
      if (tiles.length === 4) {
        kans.push({
          id: `ankan_${kind}`,
          type: 'ankan',
          kindIndex: kind,
          label: `暗杠 ${kindLabel(kind)}`,
          tileIds: tiles.map((t) => t.id),
        });
      }
    }

    for (const om of seat.openMelds) {
      if (om.type !== 'pon') continue;
      const matching = closed.find(
        (t) => t.material !== 'wild' && tileKindIndex(t.suit, t.value) === om.baseKind
      );
      if (matching) {
        kans.push({
          id: `kakan_${om.baseKind}`,
          type: 'kakan',
          kindIndex: om.baseKind,
          label: `加杠 ${kindLabel(om.baseKind)}`,
          tileIds: [matching.id],
          openMeldId: om.id,
        });
      }
    }
  }

  return { canTsumo, kans };
}

export function getClaimOptionsForSeat(
  seat: SeatState,
  discardedTile: Tile,
  fromSeat: SeatIndex
): ClaimOption[] {
  if (seat.seat === fromSeat) return [];
  const options: ClaimOption[] = [];
  const closed = seat.hand;

  if (canWinWithTile(closed, discardedTile, seat.openMelds)) {
    options.push({
      id: `cl_ron_${claimSeq++}`,
      type: 'ron',
      tile: discardedTile,
      fromSeat,
      consumeIds: [],
    });
  }

  if (discardedTile.material === 'wild') return options;

  const targetKind = tileKindIndex(discardedTile.suit, discardedTile.value);
  const matching = closed.filter(
    (t) => t.material !== 'wild' && tileKindIndex(t.suit, t.value) === targetKind
  );

  if (matching.length >= 3) {
    options.push({
      id: `cl_kan_${claimSeq++}`,
      type: 'minkan',
      tile: discardedTile,
      fromSeat,
      consumeIds: matching.slice(0, 3).map((t) => t.id),
    });
  }

  if (matching.length >= 2) {
    options.push({
      id: `cl_pon_${claimSeq++}`,
      type: 'pon',
      tile: discardedTile,
      fromSeat,
      consumeIds: matching.slice(0, 2).map((t) => t.id),
    });
  }

  const isFromKamicha = nextSeat(fromSeat) === seat.seat;
  if (isFromKamicha && discardedTile.suit !== 'z') {
    const suit = discardedTile.suit;
    const v = discardedTile.value;
    const findOne = (val: number, excludeIds: string[] = []): Tile | undefined =>
      closed.find(
        (t) =>
          t.material !== 'wild' &&
          t.suit === suit &&
          t.value === val &&
          !excludeIds.includes(t.id)
      );

    for (const [a, b] of [
      [v - 2, v - 1],
      [v - 1, v + 1],
      [v + 1, v + 2],
    ] as [number, number][]) {
      if (a < 1 || a > 9 || b < 1 || b > 9) continue;
      const ta = findOne(a);
      const tb = ta ? findOne(b, [ta.id]) : undefined;
      if (ta && tb) {
        const sortedVals = [a, b, v].sort((x, y) => x - y);
        options.push({
          id: `cl_chi_${claimSeq++}`,
          type: 'chi',
          tile: discardedTile,
          fromSeat,
          consumeIds: [ta.id, tb.id],
          comboLabel: `${a}${b} 吃 ${sortedVals.join('')}`,
        });
      }
    }
  }

  return options;
}

function isSeatMenzen(seat: SeatState): boolean {
  return seat.openMelds.every((m) => m.type === 'ankan');
}

function syncHumanGold(state: MahjongTableState, seats: [SeatState, SeatState, SeatState, SeatState]): number {
  const refSeat = state.phase === 'shop' ? state.shopSeat : state.activeHumanSeat ?? 0;
  return seats[refSeat]?.gold ?? state.gold;
}

function prepareHumanFocus(
  state: MahjongTableState,
  targetSeat: SeatIndex
): Pick<MahjongTableState, 'activeHumanSeat' | 'handoffToSeat' | 'gold'> {
  const humans = getHumanSeats(state.seats);
  const needHandoff = humans.length >= 2 && state.activeHumanSeat !== targetSeat;
  return {
    activeHumanSeat: needHandoff ? state.activeHumanSeat : targetSeat,
    handoffToSeat: needHandoff ? targetSeat : null,
    gold: state.seats[targetSeat].gold,
  };
}

export function confirmHandoff(state: MahjongTableState): MahjongTableState {
  if (state.handoffToSeat === null) return state;
  const target = state.handoffToSeat;
  return {
    ...state,
    activeHumanSeat: target,
    handoffToSeat: null,
    gold: state.seats[target].gold,
  };
}

function buildWinSettlement(
  state: MahjongTableState,
  winnerSeat: SeatIndex,
  kind: 'tsumo' | 'ron',
  winningTile: Tile,
  loserSeat?: SeatIndex,
  extraClosedTiles?: Tile[],
  rng: () => number = Math.random
): MahjongTableState {
  const winner = state.seats[winnerSeat];
  const closedTiles = extraClosedTiles ?? getAllClosed(winner);
  const isMenzen = isSeatMenzen(winner);
  const isHaitei = state.wall.length === 0;

  const scoreResult = scoreMahjongWin(
    closedTiles,
    winner.openMelds,
    winner.talismans,
    state.yakuLevels,
    {
      isTsumo: kind === 'tsumo',
      isMenzen,
      isRinshan: state.afterKanDraw && kind === 'tsumo',
      isHaitei,
      gold: winner.gold,
      points: winner.points,
      complexity: state.complexity,
      lostLastHand: Boolean(winner.lostLastHand),
      lossStreak: winner.lossStreak ?? (winner.lostLastHand ? 1 : 0),
      dryRun: false,
      rng,
    }
  );

  const pointDeltas: [number, number, number, number] = [0, 0, 0, 0];
  const shieldNotes: string[] = [];
  const shieldGoldBonus: [number, number, number, number] = [0, 0, 0, 0];
  let payoutNote = '';

  const applyShieldIfOwned = (victimIdx: number, rawLoss: number): number => {
    const victim = state.seats[victimIdx];
    const hasShield = victim.talismans.some((t) => t.id === 'aegis_shield');
    if (!hasShield || rawLoss <= 0) return rawLoss;
    const rawSaved = Math.max(1000, Math.round((rawLoss * 0.35) / 100) * 100);
    const saved = Math.min(rawLoss - 100, rawSaved);
    if (saved <= 0) return rawLoss;
    shieldGoldBonus[victimIdx] += 2;
    shieldNotes.push(`🛡️ ${victim.name}【金钟护体】格挡 ${saved.toLocaleString()} 点伤害并获 +$2 复仇金`);
    return rawLoss - saved;
  };

  if (kind === 'ron' && loserSeat !== undefined) {
    const actualLoss = applyShieldIfOwned(loserSeat, scoreResult.totalScore);
    pointDeltas[loserSeat] -= actualLoss;
    pointDeltas[winnerSeat] += actualLoss;
    payoutNote =
      actualLoss < scoreResult.totalScore
        ? `点炮原应赔 ${scoreResult.totalScore.toLocaleString()} 点，护体格挡后实付/实收 ${actualLoss.toLocaleString()} 点`
        : `荣和点炮全赔：${state.seats[loserSeat].name} 实付 ${actualLoss.toLocaleString()} 点 → ${winner.name} 实收 +${actualLoss.toLocaleString()} 点`;
  } else {
    // 自摸三家均摊按百点向上进位，保证赢家绝不因整除少收 100 点！
    const each = Math.max(400, Math.ceil(scoreResult.totalScore / 300) * 100);
    let totalCollected = 0;
    for (let i = 0; i < 4; i++) {
      if (i === winnerSeat) continue;
      const actualLoss = applyShieldIfOwned(i, each);
      pointDeltas[i] -= actualLoss;
      totalCollected += actualLoss;
    }
    pointDeltas[winnerSeat] += totalCollected;
    const ceilDiff = each * 3 - scoreResult.totalScore;
    payoutNote = `自摸三家均摊：每家基础 ${each.toLocaleString()} 点${
      ceilDiff > 0 ? `（百点向上进位 +${ceilDiff}）` : ''
    }${shieldNotes.length > 0 ? '，护体格挡后' : '，'}赢家实收 +${totalCollected.toLocaleString()} 点`;
  }

  // 每家独立结算金币（含利息、黄金牌、挨大牌复仇赏金与金钟护体返金）
  let displayGoldEarned = 0;
  let displayGoldDetail = '';
  const focusSeat = state.activeHumanSeat ?? 0;

  const nextSeats = state.seats.map((s, idx) => {
    const interest = Math.min(5, Math.floor(Math.max(0, s.gold) / 5));
    const lossAbs = Math.max(0, -pointDeltas[idx]);
    // 挨大牌复仇赏金：被 ≥6000 大牌打掉 ≥3000 点时 +$2，点炮挨 ≥12000 王炸时 +$3
    let revengeBonus = 0;
    if (idx !== winnerSeat && scoreResult.totalScore >= 6000 && lossAbs >= 3000) {
      revengeBonus = idx === loserSeat && scoreResult.totalScore >= 12000 ? 3 : 2;
    }
    const shieldExtra = shieldGoldBonus[idx];

    let earned = 0;
    let detail = '';
    if (idx === winnerSeat) {
      const base = kind === 'tsumo' ? 7 : 6;
      const bonus = scoreResult.goldEarned;
      earned = base + interest + bonus;
      detail = `胡牌 ${base} · 利息 ${interest}${bonus > 0 ? ` · 黄金牌 ${bonus}` : ''}`;
    } else if (idx === loserSeat) {
      earned = 3 + interest + revengeBonus + shieldExtra;
      detail = `低保 3 · 利息 ${interest}${revengeBonus > 0 ? ` · 复仇赏金 +$${revengeBonus}` : ''}${shieldExtra > 0 ? ` · 护体 +$${shieldExtra}` : ''}`;
    } else {
      earned = 4 + interest + revengeBonus + shieldExtra;
      detail = `对局 4 · 利息 ${interest}${revengeBonus > 0 ? ` · 复仇赏金 +$${revengeBonus}` : ''}${shieldExtra > 0 ? ` · 护体 +$${shieldExtra}` : ''}`;
    }
    if (idx === focusSeat) {
      displayGoldEarned = earned;
      displayGoldDetail = detail;
    }
    return {
      ...s,
      points: s.points + pointDeltas[idx],
      gold: s.gold + earned,
      lostLastHand: idx !== winnerSeat,
      lossStreak: idx === winnerSeat ? 0 : (s.lossStreak ?? 0) + 1,
    };
  }) as [SeatState, SeatState, SeatState, SeatState];

  const settlement: HandSettlement = {
    kind,
    winnerSeat,
    loserSeat,
    winningTile,
    winnerClosedTiles: sortTiles(closedTiles),
    winnerOpenMelds: winner.openMelds,
    winnerTalismans: winner.talismans,
    scoreResult,
    pointDeltas,
    tenpaiSeats: [winnerSeat],
    goldEarned: displayGoldEarned,
    goldDetail: displayGoldDetail,
    shieldNotes: shieldNotes.length > 0 ? shieldNotes : undefined,
    payoutNote,
  };

  const label = kind === 'tsumo' ? '自摸！' : '荣和！';
  return {
    ...state,
    seats: nextSeats,
    gold: syncHumanGold(state, nextSeats),
    pendingClaims: [],
    claimSkippedSeats: [],
    claimSeat: null,
    handoffToSeat: null,
    afterKanDraw: false,
    swapMode: false,
    settlement,
    callBanner: makeBanner(winnerSeat, label, 'win'),
    phase: 'hand_settlement',
    actionLog: pushLog(
      state.actionLog,
      `${winner.name} ${label}${scoreResult.totalScore.toLocaleString()} 点`
    ),
  };
}

function buildDrawSettlement(state: MahjongTableState): MahjongTableState {
  const tenpaiSeats: SeatIndex[] = [];
  for (let i = 0; i < 4; i++) {
    const s = state.seats[i];
    const closed = s.hand.slice(0, 13 - 3 * s.openMelds.length);
    if (getWaitingKinds(closed, s.openMelds).length > 0) {
      tenpaiSeats.push(i as SeatIndex);
    }
  }

  const pointDeltas: [number, number, number, number] = [0, 0, 0, 0];
  if (tenpaiSeats.length > 0 && tenpaiSeats.length < 4) {
    const totalPot = 3000;
    const gainEach = Math.round(totalPot / tenpaiSeats.length / 100) * 100;
    const notenCount = 4 - tenpaiSeats.length;
    const payEach = Math.round((gainEach * tenpaiSeats.length) / notenCount / 100) * 100;
    for (let i = 0; i < 4; i++) {
      pointDeltas[i] = tenpaiSeats.includes(i as SeatIndex) ? gainEach : -payEach;
    }
  }

  const focusSeat = state.activeHumanSeat ?? 0;
  let displayGoldEarned = 0;
  let displayGoldDetail = '';

  const nextSeats = state.seats.map((s, idx) => {
    const interest = Math.min(5, Math.floor(Math.max(0, s.gold) / 5));
    const isTenpai = tenpaiSeats.includes(idx as SeatIndex);
    const earned = (isTenpai ? 5 : 4) + interest;
    if (idx === focusSeat) {
      displayGoldEarned = earned;
      displayGoldDetail = `${isTenpai ? '流局听牌 5' : '流局保底 4'} · 利息 ${interest}`;
    }
    return {
      ...s,
      points: s.points + pointDeltas[idx],
      gold: s.gold + earned,
      lostLastHand: !isTenpai,
      lossStreak: isTenpai ? (s.lossStreak ?? 0) : (s.lossStreak ?? 0) + 1,
    };
  }) as [SeatState, SeatState, SeatState, SeatState];

  return {
    ...state,
    seats: nextSeats,
    gold: syncHumanGold(state, nextSeats),
    pendingClaims: [],
    claimSkippedSeats: [],
    claimSeat: null,
    handoffToSeat: null,
    swapMode: false,
    settlement: {
      kind: 'draw',
      pointDeltas,
      tenpaiSeats,
      goldEarned: displayGoldEarned,
      goldDetail: displayGoldDetail,
    },
    callBanner: makeBanner(0, '荒牌流局', 'skill'),
    phase: 'hand_settlement',
    actionLog: pushLog(state.actionLog, '牌山摸空，荒牌流局结算罚符'),
  };
}

export function forceDrawSettlement(state: MahjongTableState): MahjongTableState {
  if (state.phase === 'hand_settlement' || state.phase === 'match_end') return state;
  return buildDrawSettlement(state);
}

function enterSeatTurnAfterDraw(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  isKanDraw = false
): MahjongTableState {
  if (state.wall.length === 0) {
    return buildDrawSettlement(state);
  }
  const wall = state.wall.slice();
  const drawn = wall.pop()!;
  const seats = state.seats.map((s, idx) =>
    idx === seatIdx ? { ...s, drawnTile: drawn } : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  const isHuman = seats[seatIdx].controller === 'human';
  const focus = isHuman ? prepareHumanFocus({ ...state, seats }, seatIdx) : {};

  return {
    ...state,
    ...focus,
    wall,
    seats,
    currentSeat: seatIdx,
    claimSeat: null,
    claimSkippedSeats: [],
    afterKanDraw: isKanDraw,
    pendingAiDiscard: false,
    aiPassAlreadyChecked: false,
    phase: isHuman ? 'player_turn' : 'ai_thinking',
  };
}

function applyOpenClaim(
  state: MahjongTableState,
  claimerSeat: SeatIndex,
  option: ClaimOption
): MahjongTableState {
  const claimer = state.seats[claimerSeat];
  const consumed = claimer.hand.filter((t) => option.consumeIds.includes(t.id));
  const newHand = sortTiles(removeTilesByIds(claimer.hand, option.consumeIds));
  const kind = tileKindIndex(option.tile.suit, option.tile.value);
  const meldTiles =
    option.type === 'chi'
      ? sortTiles([...consumed, option.tile])
      : [...consumed, option.tile];

  const openMeld: OpenMeld = {
    id: `om_${meldSeq++}`,
    type: option.type === 'chi' ? 'chi' : option.type === 'pon' ? 'pon' : 'minkan',
    tiles: meldTiles,
    baseKind:
      option.type === 'chi'
        ? Math.min(...meldTiles.map((t) => tileKindIndex(t.suit, t.value)))
        : kind,
    fromSeat: option.fromSeat,
  };

  let rewardNote = '';
  let rewardGold = 0;
  const nextSeats = state.seats.map((s, idx) => {
    if (idx === claimerSeat) {
      let nextPonDone = s.ponRewardedThisHand ?? false;
      let nextKanDone = s.kanRewardedThisHand ?? false;
      if (option.type === 'pon' && !nextPonDone) {
        rewardGold = 1;
        nextPonDone = true;
        rewardNote = '（首次碰牌 +$1）';
      } else if (option.type === 'minkan' && !nextKanDone) {
        rewardGold = 2;
        nextKanDone = true;
        rewardNote = '（首次开杠 +$2）';
      }
      return {
        ...s,
        gold: s.gold + rewardGold,
        ponRewardedThisHand: nextPonDone,
        kanRewardedThisHand: nextKanDone,
        hand: newHand,
        drawnTile: null,
        openMelds: [...s.openMelds, openMeld],
      };
    }
    if (idx === option.fromSeat && s.discards.length > 0) {
      const last = s.discards[s.discards.length - 1];
      if (last.id === option.tile.id) {
        return { ...s, discards: s.discards.slice(0, -1) };
      }
    }
    return s;
  }) as [SeatState, SeatState, SeatState, SeatState];

  const labelMap = { chi: '吃！', pon: '碰！', minkan: '杠！', ron: '荣和！' };
  const baseState: MahjongTableState = {
    ...state,
    seats: nextSeats,
    gold: syncHumanGold(state, nextSeats),
    currentSeat: claimerSeat,
    pendingClaims: [],
    claimSkippedSeats: [],
    claimSeat: null,
    lastDiscard: null,
    callBanner: makeBanner(
      claimerSeat,
      `${labelMap[option.type]}${rewardGold > 0 ? ` +$${rewardGold}` : ''}`,
      option.type === 'minkan' ? 'kan' : option.type === 'ron' ? 'win' : option.type
    ),
    actionLog: pushLog(
      state.actionLog,
      `${claimer.name} ${labelMap[option.type]}${kindLabel(kind)}${rewardNote}`
    ),
  };

  if (option.type === 'minkan') {
    return enterSeatTurnAfterDraw(baseState, claimerSeat, true);
  }

  // 吃/碰后手牌数已为 14 - 3*melds，必须直接切 1 张牌，严禁再补摸！
  const isHuman = nextSeats[claimerSeat].controller === 'human';
  const focus = isHuman ? prepareHumanFocus(baseState, claimerSeat) : {};
  return {
    ...baseState,
    ...focus,
    pendingAiDiscard: true,
    phase: isHuman ? 'player_turn' : 'ai_thinking',
  };
}

/**
 * 通用弃牌后拦截检查：支持 0~4 任意组合真人与人机，并持久化已跳过的座位防止多真人过牌死循环
 */
function resolveClaimsAfterDiscard(
  state: MahjongTableState,
  fromSeat: SeatIndex,
  tile: Tile,
  rng: () => number,
  skipHumanSeats: readonly SeatIndex[] = []
): MahjongTableState {
  const mergedSkipped = Array.from(
    new Set<SeatIndex>([...(state.claimSkippedSeats ?? []), ...skipHumanSeats])
  );
  const skipSet = new Set<SeatIndex>(mergedSkipped);

  // 1. 先检查荣和（逆时针优先，真人若能荣和优先给弹窗）
  for (let offset = 1; offset <= 3; offset++) {
    const sIdx = ((fromSeat + offset) % 4) as SeatIndex;
    const seat = state.seats[sIdx];
    if (seat.controller === 'human') {
      if (skipSet.has(sIdx)) continue;
      const opts = getClaimOptionsForSeat(seat, tile, fromSeat);
      if (opts.some((o) => o.type === 'ron')) {
        const focus = prepareHumanFocus(state, sIdx);
        return {
          ...state,
          ...focus,
          claimSeat: sIdx,
          pendingClaims: opts,
          claimSkippedSeats: mergedSkipped,
          aiQueueAfterPlayerPass: nextSeat(fromSeat),
          phase: 'claim_prompt',
        };
      }
    } else if (canWinWithTile(seat.hand, tile, seat.openMelds)) {
      return buildWinSettlement(
        state,
        sIdx,
        'ron',
        tile,
        fromSeat,
        [...seat.hand, tile],
        rng
      );
    }
  }

  // 2. 检查其他未跳过的真人吃/碰/明杠响应
  for (let offset = 1; offset <= 3; offset++) {
    const sIdx = ((fromSeat + offset) % 4) as SeatIndex;
    const seat = state.seats[sIdx];
    if (seat.controller !== 'human' || skipSet.has(sIdx)) continue;
    const opts = getClaimOptionsForSeat(seat, tile, fromSeat);
    if (opts.length > 0) {
      const focus = prepareHumanFocus(state, sIdx);
      return {
        ...state,
        ...focus,
        claimSeat: sIdx,
        pendingClaims: opts,
        claimSkippedSeats: mergedSkipped,
        aiQueueAfterPlayerPass: nextSeat(fromSeat),
        phase: 'claim_prompt',
      };
    }
  }

  // 3. 检查 AI 碰牌
  for (let offset = 1; offset <= 3; offset++) {
    const sIdx = ((fromSeat + offset) % 4) as SeatIndex;
    const seat = state.seats[sIdx];
    if (seat.controller === 'human' || tile.material === 'wild') continue;
    const opts = getClaimOptionsForSeat(seat, tile, fromSeat);
    const ponOpt = opts.find((o) => o.type === 'pon');
    if (ponOpt) {
      const chance = seat.personality === 'triplet' ? 0.78 : 0.42;
      if (rng() < chance) {
        return applyOpenClaim(state, sIdx, ponOpt);
      }
    }
  }

  // 4. 无人拦截，下家摸牌
  return enterSeatTurnAfterDraw(state, nextSeat(fromSeat), false);
}

/**
 * 执行任意座位切牌（真人或外部 LLM）
 */
export function discardTileForSeat(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  tileId: string,
  rng: () => number = Math.random
): MahjongTableState {
  const actor = state.seats[seatIdx];
  const all = getAllClosed(actor);
  const discarded = all.find((t) => t.id === tileId);
  if (!discarded) return state;

  const remainingClosed = sortTiles(removeTilesByIds(all, [tileId]));
  const updatedSeats = state.seats.map((s, idx) =>
    idx === seatIdx
      ? {
          ...s,
          hand: remainingClosed,
          drawnTile: null,
          discards: [...s.discards, discarded],
        }
      : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  const afterDiscard: MahjongTableState = {
    ...state,
    seats: updatedSeats,
    lastDiscard: { seat: seatIdx, tile: discarded },
    claimSkippedSeats: [],
    afterKanDraw: false,
    swapMode: false,
    callBanner: null,
    pendingAiDiscard: false,
    actionLog: pushLog(
      state.actionLog,
      `${actor.name} 打出 ${kindLabel(tileKindIndex(discarded.suit, discarded.value))}`
    ),
  };

  return resolveClaimsAfterDiscard(afterDiscard, seatIdx, discarded, rng);
}

export function playerDiscardTile(
  state: MahjongTableState,
  tileId: string,
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  return discardTileForSeat(state, state.currentSeat, tileId, rng);
}

export function playerDeclareTsumo(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  const seatIdx = state.currentSeat;
  const p = state.seats[seatIdx];
  const all = getAllClosed(p);
  if (!canWinClosed(all, p.openMelds)) return state;
  const winTile = p.drawnTile ?? all[all.length - 1];
  return buildWinSettlement(state, seatIdx, 'tsumo', winTile, undefined, all, rng);
}

export function playerDeclareSelfKan(
  state: MahjongTableState,
  kan: SelfKanOption
): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  return declareSelfKanForSeat(state, state.currentSeat, kan);
}

export function declareSelfKanForSeat(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  kan: SelfKanOption
): MahjongTableState {
  const p = state.seats[seatIdx];
  const all = getAllClosed(p);

  if (kan.type === 'ankan') {
    const tiles = all.filter((t) => kan.tileIds.includes(t.id));
    if (tiles.length !== 4) return state;
    const newHand = sortTiles(removeTilesByIds(all, kan.tileIds));
    const meld: OpenMeld = {
      id: `om_${meldSeq++}`,
      type: 'ankan',
      tiles,
      baseKind: kan.kindIndex,
    };
    const kanBonus = p.kanRewardedThisHand ? 0 : 2;
    const nextSeats = state.seats.map((s, idx) =>
      idx === seatIdx
        ? {
            ...s,
            gold: s.gold + kanBonus,
            kanRewardedThisHand: true,
            hand: newHand,
            drawnTile: null,
            openMelds: [...s.openMelds, meld],
          }
        : s
    ) as [SeatState, SeatState, SeatState, SeatState];

    return enterSeatTurnAfterDraw(
      {
        ...state,
        seats: nextSeats,
        gold: syncHumanGold(state, nextSeats),
        callBanner: makeBanner(seatIdx, kanBonus > 0 ? '暗杠！+$2' : '暗杠！', 'kan'),
        actionLog: pushLog(
          state.actionLog,
          `${p.name} 暗杠 ${kindLabel(kan.kindIndex)}${kanBonus > 0 ? '（首次开杠 +$2）' : ''}`
        ),
      },
      seatIdx,
      true
    );
  }

  const addTile = all.find((t) => t.id === kan.tileIds[0]);
  if (!addTile || !kan.openMeldId) return state;
  const newHand = sortTiles(removeTilesByIds(all, [addTile.id]));
  const kakanBonus = p.kanRewardedThisHand ? 0 : 2;
  const nextSeats = state.seats.map((s, idx) => {
    if (idx !== seatIdx) return s;
    return {
      ...s,
      gold: s.gold + kakanBonus,
      kanRewardedThisHand: true,
      hand: newHand,
      drawnTile: null,
      openMelds: s.openMelds.map((om) =>
        om.id === kan.openMeldId ? { ...om, type: 'kakan' as const, tiles: [...om.tiles, addTile] } : om
      ),
    };
  }) as [SeatState, SeatState, SeatState, SeatState];

  return enterSeatTurnAfterDraw(
    {
      ...state,
      seats: nextSeats,
      gold: syncHumanGold(state, nextSeats),
      callBanner: makeBanner(seatIdx, kakanBonus > 0 ? '加杠！+$2' : '加杠！', 'kan'),
      actionLog: pushLog(
        state.actionLog,
        `${p.name} 加杠 ${kindLabel(kan.kindIndex)}${kakanBonus > 0 ? '（首次开杠 +$2）' : ''}`
      ),
    },
    seatIdx,
    true
  );
}

export function useSwapSkillForSeat(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  tileId: string
): MahjongTableState {
  const p = state.seats[seatIdx];
  const cost = getSwapSkillCost(p, state.complexity);
  if (p.swapSkillLeft <= 0 || state.wall.length === 0 || p.gold < cost) return state;
  const all = getAllClosed(p);
  const target = all.find((t) => t.id === tileId);
  if (!target) return state;

  const wall = state.wall.slice();
  const replacement = wall.pop()!;
  wall.unshift(target);

  const rest = sortTiles(removeTilesByIds(all, [tileId]));
  const nextSeats = state.seats.map((s, idx) =>
    idx === seatIdx
      ? {
          ...s,
          gold: s.gold - cost,
          hand: rest,
          drawnTile: replacement,
          swapSkillLeft: s.swapSkillLeft - 1,
          swapUsedThisHand: (s.swapUsedThisHand ?? 0) + 1,
        }
      : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  return {
    ...state,
    wall,
    seats: nextSeats,
    gold: syncHumanGold(state, nextSeats),
    swapMode: false,
    callBanner: makeBanner(seatIdx, cost > 0 ? `偷天换日 -$${cost}` : '偷天换日！', 'skill'),
    actionLog: pushLog(
      state.actionLog,
      `${p.name} 发动【偷天换日】${cost > 0 ? `(-$${cost})` : '(免费)'} 换出 ${kindLabel(tileKindIndex(target.suit, target.value))}`
    ),
  };
}

/**
 * 指定花色定向换牌（服务染手/混一色/清一色构筑）：消耗 2 次换牌次数 + $2 金币，优先从牌山抽一张目标花色牌。
 */
export function useTargetedSwapForSeat(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  tileId: string,
  targetSuit: 'm' | 'p' | 's'
): MahjongTableState {
  if (!getComplexityPreset(state.complexity).enableTargetedSwap) return state;
  const p = state.seats[seatIdx];
  const cost = getTargetedSwapCost(p, state.complexity);
  if (
    p.swapSkillLeft < TARGETED_SWAP_CHARGES ||
    state.wall.length === 0 ||
    p.gold < cost
  ) {
    return state;
  }
  const all = getAllClosed(p);
  const target = all.find((t) => t.id === tileId);
  if (!target) return state;

  const wall = state.wall.slice();
  // 从牌山末尾（靠近顶）优先寻找指定花色牌
  let pickIdx = -1;
  for (let i = wall.length - 1; i >= 0; i--) {
    if (wall[i].suit === targetSuit) {
      pickIdx = i;
      break;
    }
  }
  const replacement = pickIdx >= 0 ? wall.splice(pickIdx, 1)[0] : wall.pop()!;
  wall.unshift(target);

  const suitLabel = targetSuit === 'm' ? '万' : targetSuit === 'p' ? '筒' : '条';
  const rest = sortTiles(removeTilesByIds(all, [tileId]));
  const nextSeats = state.seats.map((s, idx) =>
    idx === seatIdx
      ? {
          ...s,
          gold: s.gold - cost,
          hand: rest,
          drawnTile: replacement,
          swapSkillLeft: s.swapSkillLeft - TARGETED_SWAP_CHARGES,
          swapUsedThisHand: (s.swapUsedThisHand ?? 0) + TARGETED_SWAP_CHARGES,
          targetedSwapUsedThisHand: (s.targetedSwapUsedThisHand ?? 0) + 1,
        }
      : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  return {
    ...state,
    wall,
    seats: nextSeats,
    gold: syncHumanGold(state, nextSeats),
    swapMode: false,
    callBanner: makeBanner(seatIdx, `定向换${suitLabel}！`, 'skill'),
    actionLog: pushLog(
      state.actionLog,
      `${p.name} 定向换【${suitLabel}】(${cost === 0 ? '免费' : `-$${cost}`})，换出 ${kindLabel(tileKindIndex(target.suit, target.value))}`
    ),
  };
}

export function playerUseTargetedSwap(
  state: MahjongTableState,
  tileId: string,
  targetSuit: 'm' | 'p' | 's'
): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  return useTargetedSwapForSeat(state, state.currentSeat, tileId, targetSuit);
}

export function playerUseSwapSkill(state: MahjongTableState, tileId: string): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  return useSwapSkillForSeat(state, state.currentSeat, tileId);
}

export function playerToggleSwapMode(state: MahjongTableState): MahjongTableState {
  if (state.phase !== 'player_turn') return state;
  const seat = state.seats[state.currentSeat];
  if (seat.swapSkillLeft <= 0 || state.wall.length === 0) return state;
  return { ...state, swapMode: !state.swapMode };
}

export function playerRespondClaim(
  state: MahjongTableState,
  choice: ClaimOption | 'pass',
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'claim_prompt' || state.claimSeat === null) return state;
  const claimer = state.claimSeat;

  if (choice === 'pass') {
    const ld = state.lastDiscard;
    const nextSkipped = Array.from(
      new Set<SeatIndex>([...(state.claimSkippedSeats ?? []), claimer])
    );
    const cleared: MahjongTableState = {
      ...state,
      pendingClaims: [],
      claimSeat: null,
      claimSkippedSeats: nextSkipped,
    };
    if (!ld) {
      return enterSeatTurnAfterDraw(cleared, nextSeat(state.currentSeat), false);
    }
    return resolveClaimsAfterDiscard(cleared, ld.seat, ld.tile, rng, nextSkipped);
  }

  if (choice.type === 'ron') {
    const p = state.seats[claimer];
    return buildWinSettlement(
      state,
      claimer,
      'ron',
      choice.tile,
      choice.fromSeat,
      [...p.hand, choice.tile],
      rng
    );
  }

  return applyOpenClaim(state, claimer, choice);
}

export function chooseAiDiscard(seat: SeatState): Tile {
  const all = getAllClosed(seat);
  const counts = new Array<number>(34).fill(0);
  for (const t of all) {
    if (t.material !== 'wild') counts[tileKindIndex(t.suit, t.value)]++;
  }

  let bestTile = all[all.length - 1];
  let bestScore = Infinity;

  for (const t of all) {
    let score = 0;
    if (t.material === 'wild') {
      score += 500;
    } else {
      const k = tileKindIndex(t.suit, t.value);
      const cnt = counts[k];
      if (cnt >= 3) score += seat.personality === 'triplet' ? 110 : 85;
      else if (cnt === 2) score += seat.personality === 'triplet' ? 58 : 42;

      if (t.suit !== 'z') {
        const v = t.value;
        if (v > 1 && counts[k - 1] > 0) score += 26;
        if (v < 9 && counts[k + 1] > 0) score += 26;
        if (v > 2 && counts[k - 2] > 0) score += 12;
        if (v < 8 && counts[k + 2] > 0) score += 12;
        score += 5 - Math.abs(v - 5);
        if (seat.personality === 'flush') {
          const sameSuit = all.filter((x) => x.suit === t.suit).length;
          score += sameSuit * 4;
        }
      } else {
        score -= cnt === 1 ? 18 : -10;
        if (t.value >= 5) score += 6;
      }
    }

    if (t.material === 'red') score += 18;
    if (t.material === 'gold') score += 12;
    if (t.material === 'steel') score += 10;
    if (t.material === 'glass') score += 14;

    if (score < bestScore) {
      bestScore = score;
      bestTile = t;
    }
  }

  return bestTile;
}

export function stepAiTurn(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'ai_thinking') return state;
  const seatIdx = state.currentSeat;
  let cur = state;
  let ai = cur.seats[seatIdx];

  if (ai.controller === 'human') {
    return enterSeatTurnAfterDraw(cur, seatIdx, false);
  }

  if (!cur.pendingAiDiscard && !ai.drawnTile) {
    if (cur.wall.length === 0) {
      return buildDrawSettlement(cur);
    }
    const wall = cur.wall.slice();
    const drawn = wall.pop()!;
    const seats = cur.seats.map((s, idx) =>
      idx === seatIdx ? { ...s, drawnTile: drawn } : s
    ) as [SeatState, SeatState, SeatState, SeatState];
    cur = { ...cur, wall, seats };
    ai = cur.seats[seatIdx];
  }

  const allClosed = getAllClosed(ai);
  if (canWinClosed(allClosed, ai.openMelds)) {
    const winTile = ai.drawnTile ?? allClosed[allClosed.length - 1];
    return buildWinSettlement(cur, seatIdx, 'tsumo', winTile, undefined, allClosed, rng);
  }

  const discarded = chooseAiDiscard(ai);
  return discardTileForSeat(cur, seatIdx, discarded.id, rng);
}

/**
 * 统计指定视角在当前牌桌上全部可见牌的枚数（4家牌河 + 4家可见明副露 + 自己暗牌），用于精准扣减听牌绝张
 */
export function computeVisibleKindCounts(state: MahjongTableState, viewerSeat: SeatIndex): number[] {
  const counts = new Array<number>(34).fill(0);
  const addTile = (t: Tile) => {
    if (t.material === 'wild') return;
    counts[tileKindIndex(t.suit, t.value)]++;
  };
  for (const s of state.seats) {
    for (const d of s.discards) addTile(d);
    for (const om of s.openMelds) {
      // 他家暗杠不可见，自己的暗杠与所有明副露可见
      if (om.type === 'ankan' && s.seat !== viewerSeat) continue;
      for (const t of om.tiles) addTile(t);
    }
  }
  const me = state.seats[viewerSeat];
  for (const t of getAllClosed(me)) addTile(t);
  return counts;
}

/**
 * 为 AI 挑选【偷天换日】/【定向换花色】时最适合换出的孤张废牌：
 * 严禁挑选百搭赖子、特殊材质牌、对子/刻子、或已与邻牌连成顺子/搭子的牌。
 */
function pickWorstSwapSacrifice(all: readonly Tile[], protectedSuit?: 'm' | 'p' | 's'): Tile | null {
  const counts = new Array<number>(34).fill(0);
  for (const t of all) {
    if (t.material !== 'wild') counts[tileKindIndex(t.suit, t.value)]++;
  }

  let bestTile: Tile | null = null;
  let bestScore = Infinity;

  for (const t of all) {
    if (t.material === 'wild') continue;
    if (protectedSuit && t.suit === protectedSuit) continue;
    const k = tileKindIndex(t.suit, t.value);
    const cnt = counts[k];
    let score = 0;

    // 材质牌极高保护权重，避免被当成废牌换走
    if (t.material !== 'normal') score += 120;
    // 对子/刻子极高保护，绝不拆对子/刻子
    if (cnt >= 3) score += 200;
    else if (cnt === 2) score += 110;

    if (t.suit === 'z') {
      // 孤张字牌是最理想的换出目标
      score += cnt === 1 ? -40 : 10;
      if (t.value >= 5) score += 5; // 三元牌略优先于客风保留
    } else {
      const v = t.value;
      const hasL1 = v > 1 && counts[k - 1] > 0;
      const hasR1 = v < 9 && counts[k + 1] > 0;
      const hasL2 = v > 2 && counts[k - 2] > 0;
      const hasR2 = v < 8 && counts[k + 2] > 0;
      if (hasL1 && hasR1) score += 95; // 成品顺子中张
      else if (hasL1 || hasR1) score += 55; // 两面/边张搭子
      if (hasL2 || hasR2) score += 22; // 嵌张搭子
      // 孤张边牌（1/9）优先换出
      score += (5 - Math.abs(v - 5)) * 2;
    }

    if (score < bestScore) {
      bestScore = score;
      bestTile = t;
    }
  }

  // 如果非保护花色全是对子/成品顺子/材质牌（最低分 >= 80），宁可不强推换牌目标
  if (bestTile && bestScore >= 90) return null;
  return bestTile;
}

/**
 * ====== 外部真实大模型 AI 决策接入接口（供 scripts/ai-arena.ts 与 neon-arena-bridge.ts 使用） ======
 */
export function ensureTurnTileDrawn(
  state: MahjongTableState,
  seatIdx: SeatIndex
): MahjongTableState {
  const s = state.seats[seatIdx];
  const closedCount = s.hand.length + (s.drawnTile ? 1 : 0);
  const expectedFull = (4 - s.openMelds.length) * 3 + 2;
  // 硬校验防大相公：吃/碰后已满足 14 - 3*副露 张牌，或 pendingAiDiscard/drawnTile 已存在时严禁再摸牌！
  if (state.pendingAiDiscard || s.drawnTile || closedCount >= expectedFull) return state;
  if (state.wall.length === 0) return buildDrawSettlement(state);
  const wall = state.wall.slice();
  const drawn = wall.pop()!;
  const seats = state.seats.map((seat, idx) =>
    idx === seatIdx ? { ...seat, drawnTile: drawn } : seat
  ) as [SeatState, SeatState, SeatState, SeatState];
  return { ...state, wall, seats, currentSeat: seatIdx };
}

export function getLegalActionsForSeat(
  state: MahjongTableState,
  seatIdx: SeatIndex
): LegalAction[] {
  const seat = state.seats[seatIdx];
  const actions: LegalAction[] = [];

  if (state.phase === 'claim_prompt' && state.claimSeat === seatIdx) {
    for (const c of state.pendingClaims) {
      actions.push({
        code: `${c.type}:${c.id}`,
        kind: c.type,
        label:
          c.type === 'ron'
            ? `荣和胡牌（${tileLabel(c.tile)}）`
            : c.type === 'pon'
              ? `碰（${tileLabel(c.tile)}）`
              : c.type === 'minkan'
                ? `明杠（${tileLabel(c.tile)}）`
                : c.comboLabel ?? `吃（${tileLabel(c.tile)}）`,
        claimId: c.id,
      });
    }
    actions.push({ code: 'pass', kind: 'pass', label: '过（不吃碰杠）' });
    return actions;
  }

  const self = getSeatSelfActions(seat);
  if (self.canTsumo) {
    actions.push({ code: 'tsumo', kind: 'tsumo', label: '自摸胡牌！' });
  }
  for (const k of self.kans) {
    actions.push({
      code: `${k.type}:${k.id}`,
      kind: k.type,
      label: k.label,
      kanId: k.id,
    });
  }

  const all = getAllClosed(seat);
  const seen = new Set<string>();
  for (const t of all) {
    const key = `${t.suit}${t.value}${t.material}`;
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push({
      code: `discard:${t.id}`,
      kind: 'discard',
      label: `打出 ${tileLabel(t)}${t.material !== 'normal' ? `[${t.material}]` : ''}`,
      tileId: t.id,
    });
  }

  const swapCost = getSwapSkillCost(seat, state.complexity);
  if (seat.swapSkillLeft > 0 && state.wall.length > 0 && all.length > 0 && seat.gold >= swapCost) {
    const worst = pickWorstSwapSacrifice(all);
    if (worst) {
      actions.push({
        code: `swap:${worst.id}`,
        kind: 'swap',
        label: `偷天换日（换掉孤张 ${tileLabel(worst)}，${swapCost === 0 ? '免费' : `-$${swapCost}`}，剩${seat.swapSkillLeft}次）`,
        tileId: worst.id,
      });
    }
  }

  // 定向换花色（仅在当前复杂度启用时提供；首次享 $1 折扣，绝地翻盘令首次免费）
  const targetedCost = getTargetedSwapCost(seat, state.complexity);
  if (
    getComplexityPreset(state.complexity).enableTargetedSwap &&
    seat.swapSkillLeft >= TARGETED_SWAP_CHARGES &&
    seat.gold >= targetedCost &&
    state.wall.length > 0 &&
    all.length > 0
  ) {
    const suitCounts: Record<'m' | 'p' | 's', number> = { m: 0, p: 0, s: 0 };
    for (const t of all) {
      if (t.suit === 'm' || t.suit === 'p' || t.suit === 's') suitCounts[t.suit]++;
    }
    for (const om of seat.openMelds) {
      for (const t of om.tiles) {
        if (t.suit === 'm' || t.suit === 'p' || t.suit === 's') suitCounts[t.suit]++;
      }
    }
    const talismanSuits: ('m' | 'p' | 's')[] = [];
    for (const tal of seat.talismans) {
      if (tal.id === 'ten_thousand_wealth') talismanSuits.push('m');
      if (tal.id === 'coin_collector') talismanSuits.push('p');
      if (tal.id === 'bamboo_master') talismanSuits.push('s');
    }
    const orderedByCount = (['m', 'p', 's'] as const)
      .filter((s) => suitCounts[s] >= 3)
      .sort((a, b) => suitCounts[b] - suitCounts[a]);
    const candidateSuits = Array.from(new Set<'m' | 'p' | 's'>([...talismanSuits, ...orderedByCount])).slice(0, 2);

    for (const targetSuit of candidateSuits) {
      const sacrifice = pickWorstSwapSacrifice(all, targetSuit);
      if (!sacrifice) continue;
      const suitName = targetSuit === 'm' ? '万' : targetSuit === 'p' ? '筒' : '条';
      actions.push({
        code: `targeted_swap:${targetSuit}:${sacrifice.id}`,
        kind: 'targeted_swap',
        label: `定向换${suitName}（换掉孤张 ${tileLabel(sacrifice)}，耗${TARGETED_SWAP_CHARGES}次${targetedCost === 0 ? '免费' : `-$${targetedCost}`}）`,
        tileId: sacrifice.id,
        targetSuit,
      });
    }
  }

  return actions;
}

export function buildSeatObservation(state: MahjongTableState, seatIdx: SeatIndex): string {
  const seat = state.seats[seatIdx];
  const all = getAllClosed(seat);
  const handStr = all
    .map((t) => `${tileLabel(t)}${t.material !== 'normal' ? `(${t.material})` : ''}`)
    .join(' ');
  const visibleCounts = computeVisibleKindCounts(state, seatIdx);
  const tenpai = analyzeTenpai(all, seat.openMelds, visibleCounts);
  const openStr =
    seat.openMelds.length > 0
      ? seat.openMelds.map((m) => `${m.type}:${m.tiles.map(tileLabel).join('')}`).join(', ')
      : '无';
  const talStr =
    seat.talismans.length > 0
      ? seat.talismans.map((t) => `${t.name}(${t.desc})`).join('；')
      : '无';
  const swapCost = getSwapSkillCost(seat, state.complexity);
  const rewardHints = [
    seat.ponRewardedThisHand ? '' : '首碰+$1未领',
    seat.kanRewardedThisHand ? '' : '首杠+$2未领',
  ]
    .filter(Boolean)
    .join('/');
  const otherStr = state.seats
    .filter((s) => s.seat !== seatIdx)
    .map(
      (s) =>
        `${s.name}: ${s.points}点 副露${s.openMelds.length} 符[${
          s.talismans.map((t) => t.name).join(',') || '无'
        }] 舍牌[${s.discards.slice(-6).map(tileLabel).join(',')}]`
    )
    .join(' | ');

  const bestRec = tenpai.discardRecommendations[0];
  const recStr = bestRec
    ? `；推荐切[${kindLabel(bestRec.discardKind)}]听[${bestRec.waits
        .slice(0, 4)
        .map((w) => {
          const rem = bestRec.remainingCounts?.[w];
          return rem === 0 ? `${kindLabel(w)}(绝张!)` : rem !== undefined ? `${kindLabel(w)}(剩${rem})` : kindLabel(w);
        })
        .join('、')}]`
    : '';

  return [
    `当前：东${state.handNumber}局，余牌${state.wall.length}张，你的风位=${WIND_LABELS[(seatIdx - state.dealerSeat + 4) % 4]}，点数=${seat.points}，金币=$${seat.gold}，偷天换日剩${seat.swapSkillLeft}次(下次${swapCost === 0 ? '免费' : `$${swapCost}`})${rewardHints ? `，${rewardHints}` : ''}`,
    `你的护身符：${talStr}`,
    `你的暗牌(${all.length}张)：${handStr}`,
    `你的副露：${openStr}`,
    `听牌分析：${tenpai.readyProgress}${recStr}`,
    `其他三家：${otherStr}`,
  ].join('\n');
}

export function applySeatAction(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  action: LegalAction,
  thought?: string,
  rng: () => number = Math.random
): MahjongTableState {
  const stampedSeats = thought
    ? (state.seats.map((s, idx) =>
        idx === seatIdx ? { ...s, lastThought: thought } : s
      ) as [SeatState, SeatState, SeatState, SeatState])
    : state.seats;
  const s = { ...state, seats: stampedSeats };

  if (s.phase === 'claim_prompt' && s.claimSeat === seatIdx) {
    if (action.kind === 'pass') return playerRespondClaim(s, 'pass', rng);
    const opt = s.pendingClaims.find((c) => c.id === action.claimId);
    if (opt) return playerRespondClaim(s, opt, rng);
    return playerRespondClaim(s, 'pass', rng);
  }

  if (action.kind === 'tsumo') {
    const p = s.seats[seatIdx];
    const all = getAllClosed(p);
    const winTile = p.drawnTile ?? all[all.length - 1];
    return buildWinSettlement(s, seatIdx, 'tsumo', winTile, undefined, all, rng);
  }
  if (action.kind === 'ankan' || action.kind === 'kakan') {
    const self = getSeatSelfActions(s.seats[seatIdx]);
    const kan = self.kans.find((k) => k.id === action.kanId);
    if (kan) return declareSelfKanForSeat(s, seatIdx, kan);
  }
  if (action.kind === 'targeted_swap' && action.tileId && action.targetSuit) {
    return useTargetedSwapForSeat(s, seatIdx, action.tileId, action.targetSuit);
  }
  if (action.kind === 'swap' && action.tileId) {
    return useSwapSkillForSeat(s, seatIdx, action.tileId);
  }
  if (action.kind === 'discard' && action.tileId) {
    return discardTileForSeat(s, seatIdx, action.tileId, rng);
  }
  const fallback = chooseAiDiscard(s.seats[seatIdx]);
  return discardTileForSeat(s, seatIdx, fallback.id, rng);
}

/**
 * 局结算完毕后：判断终局 or 给 AI 采购并让所有真人依次进商店
 */
export function proceedAfterSettlement(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'hand_settlement') return state;
  const someoneBusted = state.seats.some((s) => s.points < 0);
  if (state.handNumber >= state.maxHands || someoneBusted) {
    const ranked = state.seats.slice().sort((a, b) => b.points - a.points);
    return {
      ...state,
      phase: 'match_end',
      matchWinnerSeat: ranked[0].seat,
    };
  }

  // AI 自动用自己的金币按当前复杂度牌池购置 1 个护身符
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
    const pick = affordable[Math.floor(rng() * affordable.length)];
    return {
      ...s,
      gold: s.gold - pick.price,
      talismans: [...s.talismans, pick],
    };
  }) as [SeatState, SeatState, SeatState, SeatState];

  const humans = getHumanSeats(nextSeats);
  if (humans.length === 0) {
    // 0 真人观战局：直接开下一局
    return startNextHand({ ...state, seats: nextSeats }, rng);
  }

  const firstShopper = humans[0];
  return {
    ...state,
    seats: nextSeats,
    phase: 'shop',
    shopSeat: firstShopper,
    activeHumanSeat: firstShopper,
    humanShopQueue: humans.slice(1),
    gold: nextSeats[firstShopper].gold,
    shopRerollCost: BASE_REROLL_COST,
    shopItems: generateTableShopItems(
      nextSeats[firstShopper].talismans.map((t) => t.id),
      state.handNumber,
      Boolean(nextSeats[firstShopper].startWildBlessing),
      rng,
      state.complexity
    ),
  };
}

export function advanceShopOrStartNextHand(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  if (state.phase !== 'shop') return state;
  if (state.humanShopQueue.length > 0) {
    const [nextShopper, ...rest] = state.humanShopQueue;
    return {
      ...state,
      shopSeat: nextShopper,
      activeHumanSeat: nextShopper,
      humanShopQueue: rest,
      gold: state.seats[nextShopper].gold,
      shopRerollCost: BASE_REROLL_COST,
      shopItems: generateTableShopItems(
        state.seats[nextShopper].talismans.map((t) => t.id),
        state.handNumber,
        Boolean(state.seats[nextShopper].startWildBlessing),
        rng,
        state.complexity
      ),
    };
  }
  return startNextHand(state, rng);
}

export function buyTableShopItem(state: MahjongTableState, itemId: string): MahjongTableState {
  if (state.phase !== 'shop') return state;
  const shopper = state.shopSeat;
  const seat = state.seats[shopper];
  const item = state.shopItems.find((i) => i.id === itemId);
  if (!item || item.purchased || seat.gold < item.price) return state;

  if (item.kind === 'talisman') {
    if (seat.talismans.length >= state.maxTalismans) return state;
    const nextSeats = state.seats.map((s, idx) =>
      idx === shopper
        ? { ...s, gold: s.gold - item.price, talismans: [...s.talismans, item.talisman] }
        : s
    ) as [SeatState, SeatState, SeatState, SeatState];
    return {
      ...state,
      gold: nextSeats[shopper].gold,
      seats: nextSeats,
      shopItems: state.shopItems.map((i) => (i.id === itemId ? { ...i, purchased: true } : i)),
    };
  }

  if (item.kind === 'scroll') {
    const nextSeats = state.seats.map((s, idx) =>
      idx === shopper ? { ...s, gold: s.gold - item.price } : s
    ) as [SeatState, SeatState, SeatState, SeatState];
    return {
      ...state,
      gold: nextSeats[shopper].gold,
      seats: nextSeats,
      yakuLevels: {
        ...state.yakuLevels,
        [item.yakuId]: (state.yakuLevels[item.yakuId] ?? 1) + 1,
      },
      shopItems: state.shopItems.map((i) => (i.id === itemId ? { ...i, purchased: true } : i)),
    };
  }

  // mod: 公共牌山注魔（赖子/赤宝/黄金/玻璃）vs 座位私有契约（起手赖子/千手秘术）
  const mods = { ...state.tableMods };
  let grantStartWild = false;
  let grantFreeSwap = 0;
  switch (item.mod.id) {
    case 'inject_wild':
      mods.extraWilds += 2;
      break;
    case 'start_wild_blessing':
      grantStartWild = true;
      break;
    case 'inject_red':
      mods.extraRed += 4;
      break;
    case 'inject_gold':
      mods.extraGold += 5;
      break;
    case 'inject_glass':
      mods.extraGlass += 5;
      break;
    case 'extra_swap_skill':
      grantFreeSwap = 1;
      break;
  }

  const nextSeats = state.seats.map((s, idx) =>
    idx === shopper
      ? {
          ...s,
          gold: s.gold - item.price,
          startWildBlessing: s.startWildBlessing || grantStartWild,
          freeSwapBonus: (s.freeSwapBonus ?? 0) + grantFreeSwap,
        }
      : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  return {
    ...state,
    gold: nextSeats[shopper].gold,
    seats: nextSeats,
    tableMods: mods,
    shopItems: state.shopItems.map((i) => (i.id === itemId ? { ...i, purchased: true } : i)),
  };
}

export function rerollTableShop(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  const shopper = state.shopSeat;
  const seat = state.seats[shopper];
  if (state.phase !== 'shop' || seat.gold < state.shopRerollCost) return state;
  const nextSeats = state.seats.map((s, idx) =>
    idx === shopper ? { ...s, gold: s.gold - state.shopRerollCost } : s
  ) as [SeatState, SeatState, SeatState, SeatState];

  return {
    ...state,
    gold: nextSeats[shopper].gold,
    seats: nextSeats,
    shopRerollCost: state.shopRerollCost + 1,
    shopItems: generateTableShopItems(
      seat.talismans.map((t) => t.id),
      state.handNumber,
      Boolean(seat.startWildBlessing),
      rng,
      state.complexity
    ),
  };
}

export function sellPlayerTalisman(state: MahjongTableState, talismanId: string): MahjongTableState {
  const shopper = state.phase === 'shop' ? state.shopSeat : state.activeHumanSeat ?? 0;
  const target = state.seats[shopper].talismans.find((t) => t.id === talismanId);
  if (!target) return state;
  const refund = Math.max(2, Math.floor(target.price / 2));
  const nextSeats = state.seats.map((s, idx) =>
    idx === shopper
      ? {
          ...s,
          gold: s.gold + refund,
          talismans: s.talismans.filter((t) => t.id !== talismanId),
        }
      : s
  ) as [SeatState, SeatState, SeatState, SeatState];
  return {
    ...state,
    gold: nextSeats[shopper].gold,
    seats: nextSeats,
  };
}

export function startNextHand(
  state: MahjongTableState,
  rng: () => number = Math.random
): MahjongTableState {
  const nextHandNum = state.handNumber + 1;
  const nextDealer = nextSeat(state.dealerSeat);
  const dealt = dealHand(state.seats, nextDealer, state.tableMods, rng, state.complexity);
  const dealerIsHuman = dealt.seats[nextDealer].controller === 'human';
  const humans = getHumanSeats(dealt.seats);

  return {
    ...state,
    handNumber: nextHandNum,
    dealerSeat: nextDealer,
    currentSeat: nextDealer,
    activeHumanSeat: dealerIsHuman ? nextDealer : humans.length > 0 ? humans[0] : null,
    handoffToSeat: dealerIsHuman && humans.length >= 2 ? nextDealer : null,
    claimSeat: null,
    wall: dealt.wall,
    seats: dealt.seats,
    lastDiscard: null,
    pendingClaims: [],
    claimSkippedSeats: [],
    callBanner: null,
    afterKanDraw: false,
    pendingAiDiscard: false,
    aiQueueAfterPlayerPass: null,
    settlement: null,
    swapMode: false,
    gold: humans.length > 0 ? dealt.seats[dealerIsHuman ? nextDealer : humans[0]].gold : 0,
    phase: dealerIsHuman ? 'player_turn' : 'ai_thinking',
    actionLog: pushLog(
      state.actionLog,
      `${formatHandTitle(nextHandNum)}开始！庄家：${dealt.seats[nextDealer].name}`
    ),
  };
}
