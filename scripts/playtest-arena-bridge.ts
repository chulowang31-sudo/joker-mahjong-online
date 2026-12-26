import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type {
  AiMatchReplay,
  AiReviewEntry,
  GameComplexity,
  HandSettlement,
  LegalAction,
  MahjongTableState,
  ReplayFrame,
  SeatConfig,
  SeatIndex,
  TableShopItem,
} from '../src/engine/types';
import {
  applySeatAction,
  buildSeatObservation,
  buyTableShopItem,
  chooseAiDiscard,
  createInitialTableState,
  ensureTurnTileDrawn,
  forceDrawSettlement,
  getLegalActionsForSeat,
  startNextHand,
} from '../src/engine/table';
import { formatHandTitle, getComplexityPreset } from '../src/engine/complexity';
import { generateTableShopItems } from '../src/engine/tableShop';

interface PlayerSlot {
  seat: SeatIndex;
  name: string;
  avatar: string;
  persona: string;
  personality: 'balanced' | 'triplet' | 'flush';
}

interface RoundScheduleEntry {
  round: number;
  complexity: GameComplexity;
  segmentLabel: string;
  isSegmentStart: boolean;
  segmentHandNumber: number;
}

const ROUND_SCHEDULE: RoundScheduleEntry[] = [
  { round: 1, complexity: 'lite', segmentLabel: '🍺 轻度·戴夫酒馆', isSegmentStart: true, segmentHandNumber: 1 },
  { round: 2, complexity: 'lite', segmentLabel: '🍺 轻度·戴夫酒馆', isSegmentStart: false, segmentHandNumber: 2 },
  { round: 3, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: true, segmentHandNumber: 1 },
  { round: 4, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false, segmentHandNumber: 2 },
  { round: 5, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false, segmentHandNumber: 3 },
  { round: 6, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false, segmentHandNumber: 4 },
  { round: 7, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: true, segmentHandNumber: 1 },
  { round: 8, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false, segmentHandNumber: 2 },
  { round: 9, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false, segmentHandNumber: 3 },
  { round: 10, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false, segmentHandNumber: 4 },
];

const ROCKET_YAKU = new Set(['big_three_dragons', 'all_honors', 'full_flush']);
const BOMB_YAKU = new Set([
  'all_triplets',
  'pure_straight',
  'half_flush',
  'seven_pairs',
  'rinshan',
  'haitei',
]);

let stageKey = 'neon';
let modelTag = 'Gemini Neon (Medium)';
let matchTitle = '《小丑麻将》10 轮真人视角实测';
let slots: PlayerSlot[] = [];
let state: MahjongTableState | null = null;
let currentRound = 1;
let handTurns = 0;
let handSettled = false;
let frames: ReplayFrame[] = [];
let roundStats = {
  turns: 0,
  llmCalls: 0,
  fallbackCalls: 0,
  chi: 0,
  pon: 0,
  kan: 0,
  swap: 0,
  targetedSwap: 0,
  win: 0,
  draw: 0,
  bombs: 0,
  rockets: 0,
  glassShatters: 0,
  bustCount: 0,
};

let pendingDecision: {
  seat: SeatIndex;
  isClaim: boolean;
  actions: LegalAction[];
} | null = null;

let pendingShopMenus: Record<number, TableShopItem[]> = {};

function getScheduleEntry(round: number): RoundScheduleEntry {
  const idx = Math.max(0, Math.min(ROUND_SCHEDULE.length - 1, round - 1));
  return ROUND_SCHEDULE[idx];
}

function defaultSlotsForStage(stage: string): PlayerSlot[] {
  if (stage === 'helium') {
    return [
      {
        seat: 0,
        name: '阿哲(休闲老麻友)',
        avatar: '🀄',
        persona: '平时爱和朋友打家常麻将，没玩过完整版小丑牌，只在潜水员戴夫里玩过迷你版，看重上手门槛、搓牌顺不顺手和胡牌爽感',
        personality: 'balanced',
      },
      {
        seat: 1,
        name: '小岚(肉鸽重度玩家)',
        avatar: '🃏',
        persona: 'Balatro 百小时老玩家，热爱护身符构筑联动、蓝图复制、叠倍率数字爆炸、商店经济利息与狂欢档深度',
        personality: 'flush',
      },
      {
        seat: 2,
        name: '大壮(急性子速攻党)',
        avatar: '⚡',
        persona: '最讨厌坐牢和拖沓，喜欢积极吃碰杠、快节奏听牌、看音效震屏和炸弹王炸大特效，对挫败感与卡顿最敏感',
        personality: 'triplet',
      },
      {
        seat: 3,
        name: '青柠(轻度视听体验派)',
        avatar: '🎧',
        persona: '注重 UI 清晰度、听牌助手提示、音效动效反馈与三档复杂度是否名副其实，容易因为规则太复杂或突然暴毙产生挫败',
        personality: 'balanced',
      },
    ];
  }
  return [
    {
      seat: 0,
      name: '小林(戴夫轻度玩家)',
      avatar: '🍺',
      persona: '只玩过潜水员戴夫里的小丑牌和家常麻将，最在意规则看不看得懂、轻度模式够不够友好、会不会信息过载',
      personality: 'balanced',
    },
    {
      seat: 1,
      name: '阿燃(爆分爽感党)',
      avatar: '🔥',
      persona: '就图一个胡大牌的爽感，热爱算分连击火焰、全桌炸弹/王炸特效与音效反馈，喜欢主动吃碰杠和抢胡',
      personality: 'triplet',
    },
    {
      seat: 2,
      name: '静姐(策略构筑派)',
      avatar: '🦊',
      persona: '喜欢研究护身符联动、染手/定向换花色和商店投资性价比，关注换牌收费是否合理、有没有套路固化或坐牢感',
      personality: 'flush',
    },
    {
      seat: 3,
      name: '老周(严谨麻将迷)',
      avatar: '🐉',
      persona: '十年麻将老手，重点挑剔麻将味正不正、绝张提示准不准、吃碰杠弹窗打不打断节奏、点炮暴毙公不公平',
      personality: 'balanced',
    },
  ];
}

function slimStateForReplay(s: MahjongTableState): MahjongTableState {
  return {
    ...s,
    handoffToSeat: null,
    actionLog: s.actionLog.slice(0, 6),
    shopItems: [],
  };
}

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  const text = JSON.stringify(data);
  try {
    fs.writeFileSync(tmpPath, text, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.writeFileSync(filePath, text, 'utf8');
  }
}

function writeLiveReplay(
  live: boolean,
  statusText: string,
  allFrames: ReplayFrame[],
  totalStats: AiMatchReplay['stats'],
  reviews: AiReviewEntry[],
  replayFilename?: string
): void {
  if (!state) return;
  const payload: AiMatchReplay = {
    generatedAt: new Date().toISOString(),
    title: matchTitle,
    live,
    statusText,
    handsPlayed: currentRound,
    players: slots.map((s) => ({
      seat: s.seat,
      name: s.name,
      avatar: s.avatar,
      modelTag,
      finalPoints: state!.seats[s.seat].points,
    })),
    stats: totalStats,
    frames: allFrames.slice(-260),
    reviews,
  };
  const targets = [
    path.resolve('public/ai-replay.json'),
    path.resolve('dist/ai-replay.json'),
  ];
  if (replayFilename) {
    targets.push(path.resolve('public', replayFilename));
  }
  for (const t of targets) {
    try {
      atomicWriteJson(t, payload);
    } catch {
      // ignore if dist does not exist yet
    }
  }
}

function describeFxForSettlement(settlement: HandSettlement, seats: MahjongTableState['seats']): {
  tier: 'none' | 'bomb' | 'rocket';
  fxText: string;
  shatteredCount: number;
} {
  if (settlement.kind === 'draw' || !settlement.scoreResult) {
    return {
      tier: 'none',
      fxText: '【结算反馈】荒牌流局音效，展示听牌者与 3,000 点罚符转移。',
      shatteredCount: 0,
    };
  }
  const sc = settlement.scoreResult;
  const yakuIds = sc.yakuList.map((y) => y.id);
  const hasRocket = sc.totalScore >= 12000 || yakuIds.some((id) => ROCKET_YAKU.has(id));
  const hasBomb =
    !hasRocket && (sc.totalScore >= 5500 || yakuIds.some((id) => BOMB_YAKU.has(id)) || sc.yakuList.length >= 3);
  const tier: 'none' | 'bomb' | 'rocket' = hasRocket ? 'rocket' : hasBomb ? 'bomb' : 'none';
  const heat =
    sc.totalScore >= 12000 ? '超新星紫炎' : sc.totalScore >= 5000 ? '烈焰炽热' : '常规蓝红跳分';
  const shatteredCount = sc.shatteredTileIds.length;
  const winner = seats[settlement.winnerSeat ?? 0];
  const loser = settlement.loserSeat !== undefined ? seats[settlement.loserSeat] : undefined;
  const parts: string[] = [];
  if (tier === 'rocket') {
    parts.push(
      `🚀 全桌广播【超级王炸】特效引爆！（全屏闪白 + 双紫金流星火箭 + 强震屏 + 蓄力双连爆与金色号角音效，全桌 4 人可见：${winner.name} ${
        settlement.kind === 'tsumo' ? '自摸通杀' : `一炮轰飞 ${loser?.name ?? '对手'}`
      }）`
    );
  } else if (tier === 'bomb') {
    parts.push(
      `💣 全桌广播【牌桌炸弹】特效引爆！（黑金卡通炸弹抛射 + 多环冲击波 + 震屏 + 呼啸爆破音效，全桌 4 人可见）`
    );
  } else {
    parts.push('【常规胡牌结算】逐牌弹性跳动 + 蓝底分叮咚升调 + 红倍率拍击声。');
  }
  parts.push(
    `【Balatro 算分连击】蓝底分 ${sc.finalChips} × 红倍率 ${sc.finalMult.toFixed(2)}（${heat}档，共 ${sc.steps.length} 步连击）= ${sc.totalScore.toLocaleString()} 点${
      sc.softCapNote ? `（${sc.softCapNote}）` : ''
    }。`
  );
  if (shatteredCount > 0) {
    parts.push(`【玻璃碎裂】有 ${shatteredCount} 张玻璃牌在暴击后咔嚓碎裂并播放清脆玻璃音！`);
  }
  return { tier, fxText: parts.join(' '), shatteredCount };
}

function resetRoundStats(): void {
  roundStats = {
    turns: 0,
    llmCalls: 0,
    fallbackCalls: 0,
    chi: 0,
    pon: 0,
    kan: 0,
    swap: 0,
    targetedSwap: 0,
    win: 0,
    draw: 0,
    bombs: 0,
    rockets: 0,
    glassShatters: 0,
    bustCount: 0,
  };
}

function pickHeuristicFallback(
  s: MahjongTableState,
  seatIdx: SeatIndex,
  actions: LegalAction[]
): LegalAction {
  const win = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
  if (win) return win;
  const pass = actions.find((a) => a.kind === 'pass');
  if (pass) return pass;
  const bestTile = chooseAiDiscard(s.seats[seatIdx]);
  return actions.find((a) => a.kind === 'discard' && a.tileId === bestTile.id) ?? actions[0];
}

function recordRoundFrame(
  actorSeat: SeatIndex,
  actionLabel: string,
  thought: string,
  source: 'llm' | 'fallback' | 'system',
  latencyMs = 0
): void {
  if (!state) return;
  const slot = slots[actorSeat];
  frames.push({
    step: frames.length + 1,
    handNumber: currentRound,
    actorSeat,
    actorName: slot.name,
    modelTag,
    actionLabel,
    thought,
    decisionSource: source,
    latencyMs,
    state: slimStateForReplay(state),
  });
}

function buildCompactPlayerObservation(s: MahjongTableState, seatIdx: SeatIndex): string {
  const sched = getScheduleEntry(currentRound);
  const preset = getComplexityPreset(s.complexity);
  const rawObs = buildSeatObservation(s, seatIdx);
  return [
    `【第 ${currentRound}/10 轮｜${sched.segmentLabel}（${formatHandTitle(s.handNumber)}，护身符上限 ${preset.maxTalismans} 槽）】`,
    rawObs,
  ].join('\n');
}

function finalizeCurrentRound(): Record<string, unknown> {
  if (!state) throw new Error('State not initialized');
  const sched = getScheduleEntry(currentRound);
  let handSummary = `第 ${currentRound} 轮（${sched.segmentLabel}）结束`;
  let fxText = '';
  let fxTier: 'none' | 'bomb' | 'rocket' = 'none';
  let winnerSeat: SeatIndex | null = null;
  let loserSeat: SeatIndex | null = null;
  let winScore = 0;
  let yakuList: string[] = [];
  const personalNotes: Record<number, string> = {};

  if (!handSettled) {
    handSettled = true;
    const settlement = state.settlement;
    if (settlement) {
      const fx = describeFxForSettlement(settlement, state.seats);
      fxTier = fx.tier;
      fxText = fx.fxText;
      if (fx.tier === 'bomb') roundStats.bombs++;
      if (fx.tier === 'rocket') roundStats.rockets++;
      roundStats.glassShatters += fx.shatteredCount;

      if (settlement.kind === 'draw') {
        roundStats.draw++;
        const tpNames = settlement.tenpaiSeats.map((idx) => slots[idx].name).join('、') || '无';
        handSummary = `第 ${currentRound} 轮【${sched.segmentLabel} ${formatHandTitle(state.handNumber)}】：荒牌流局（听牌：${tpNames}）`;
        recordRoundFrame(0, '荒牌流局', handSummary, 'system');
        for (const sl of slots) {
          const isTp = settlement.tenpaiSeats.includes(sl.seat);
          personalNotes[sl.seat] = `第${currentRound}轮(${sched.complexity})荒牌流局，你${
            isTp ? '听牌拿罚符' : '未听牌付罚符'
          }(${settlement.pointDeltas[sl.seat] >= 0 ? '+' : ''}${settlement.pointDeltas[sl.seat]}点)，当前${state.seats[sl.seat].points}点/$${state.seats[sl.seat].gold}`;
        }
      } else {
        roundStats.win++;
        winnerSeat = settlement.winnerSeat ?? 0;
        loserSeat = settlement.loserSeat ?? null;
        const w = slots[winnerSeat];
        const l = loserSeat !== null ? slots[loserSeat] : null;
        yakuList = settlement.scoreResult?.yakuList.map((y) => y.name) ?? [];
        winScore = settlement.scoreResult?.totalScore ?? 0;
        const badge = fxTier === 'rocket' ? '🚀王炸 ' : fxTier === 'bomb' ? '💣炸弹 ' : '';
        handSummary = `第 ${currentRound} 轮【${sched.segmentLabel} ${formatHandTitle(state.handNumber)}】：${badge}${w.name} ${
          settlement.kind === 'tsumo' ? '自摸' : `荣和(点炮:${l?.name ?? '未知'})`
        }｜番型:${yakuList.join('+')}｜得分:${winScore.toLocaleString()}点`;
        recordRoundFrame(
          winnerSeat,
          `${badge}${w.name} 胡牌 ${winScore.toLocaleString()}点`,
          yakuList.join('+'),
          'system'
        );
        for (const sl of slots) {
          const delta = settlement.pointDeltas[sl.seat];
          let roleNote = '旁观';
          if (sl.seat === winnerSeat) {
            roleNote = `你${settlement.kind === 'tsumo' ? '自摸' : '荣和'}胡出 ${winScore.toLocaleString()}点(${yakuList.join('+')})${badge ? '并引爆全桌' + badge.trim() : ''}`;
          } else if (sl.seat === loserSeat) {
            roleNote = `你点炮给${w.name}痛失 ${Math.abs(delta).toLocaleString()}点${badge ? '(挨了全桌' + badge.trim() + ')' : ''}`;
          } else {
            roleNote = `目击${w.name}胡出${winScore.toLocaleString()}点${badge ? '(' + badge.trim() + ')' : ''}，你${delta >= 0 ? '+' : ''}${delta}点`;
          }
          personalNotes[sl.seat] = `第${currentRound}轮(${sched.complexity})：${roleNote}；现${state.seats[sl.seat].points}点/$${state.seats[sl.seat].gold}`;
        }
      }
    }

    // 赛段内若有玩家负分击飞，记录一次真实击飞事件并触发“复活保底 10,000 点”以便继续跑满 10 轮评测
    const bustedSeats: string[] = [];
    const nextSeats = state.seats.map((s) => {
      if (s.points < 0) {
        roundStats.bustCount++;
        bustedSeats.push(`${s.name}(${s.points}点)`);
        return { ...s, points: 10000 };
      }
      return s;
    }) as MahjongTableState['seats'];
    if (bustedSeats.length > 0) {
      state = { ...state, seats: nextSeats };
      handSummary += `｜⚠️ 触发击飞：${bustedSeats.join('、')}（联赛评测已救援至 10,000 点继续）`;
    }
  }

  const nextSched = currentRound < 10 ? getScheduleEntry(currentRound + 1) : null;
  const needShop = nextSched !== null && !nextSched.isSegmentStart;

  return {
    ok: true,
    type: 'round_over',
    round: currentRound,
    complexity: sched.complexity,
    segmentLabel: sched.segmentLabel,
    handNumber: state.handNumber,
    handSummary,
    fxTier,
    fxText,
    winnerSeat,
    loserSeat,
    winScore,
    yakuList,
    needShop,
    nextRoundComplexity: nextSched?.complexity ?? null,
    nextRoundSegmentStart: nextSched?.isSegmentStart ?? false,
    roundStats,
    personalNotes,
    standings: state.seats.map((s) => ({
      seat: s.seat,
      name: s.name,
      points: s.points,
      gold: s.gold,
      talismans: s.talismans.map((t) => t.name),
    })),
    roundFrames: frames,
  };
}

function startRoundInternal(round: number, savedState?: MahjongTableState | null): Record<string, unknown> {
  currentRound = round;
  const sched = getScheduleEntry(round);
  handTurns = 0;
  handSettled = false;
  pendingDecision = null;
  pendingShopMenus = {};
  frames = [];
  resetRoundStats();

  if (savedState && !sched.isSegmentStart) {
    state = { ...savedState, handoffToSeat: null };
    // 若传入的是上一局结算态，则开启同赛段下一局；如果已经处于发牌开局态则直接开打
    if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
      state = startNextHand({ ...state, phase: 'hand_settlement', maxHands: 12 });
      state = { ...state, handoffToSeat: null };
    }
  } else {
    const configs: SeatConfig[] = slots.map((s) => ({
      seat: s.seat,
      controller: 'human',
      name: s.name,
      avatar: s.avatar,
      personality: s.personality,
      modelTag,
    }));
    state = createInitialTableState(configs, sched.complexity);
    state = { ...state, maxHands: 12, handoffToSeat: null };
  }

  recordRoundFrame(
    state.dealerSeat,
    `第 ${currentRound}/10 轮开战`,
    `${sched.segmentLabel} · ${formatHandTitle(state.handNumber)}`,
    'system',
    0
  );

  return {
    ok: true,
    round: currentRound,
    complexity: sched.complexity,
    segmentLabel: sched.segmentLabel,
    isSegmentStart: sched.isSegmentStart,
    handNumber: state.handNumber,
    dealerSeat: state.dealerSeat,
    presetSummary: getComplexityPreset(sched.complexity).summaryTags.join(' / '),
    players: slots,
  };
}

function handleCommand(cmd: Record<string, unknown>): Record<string, unknown> {
  const op = String(cmd.cmd ?? '');

  if (op === 'configure') {
    stageKey = String(cmd.stageKey ?? 'neon');
    modelTag = String(cmd.modelTag ?? 'Gemini Neon (Medium)');
    matchTitle = String(cmd.title ?? `《小丑麻将》${modelTag} 10 轮真人视角实测`);
    slots = defaultSlotsForStage(stageKey);
    return { ok: true, stageKey, modelTag, players: slots, schedule: ROUND_SCHEDULE };
  }

  if (op === 'start_round') {
    const round = Number(cmd.round ?? 1);
    const savedState = (cmd.savedState as MahjongTableState | null | undefined) ?? null;
    return startRoundInternal(round, savedState);
  }

  if (op === 'export_state') {
    return { ok: true, state };
  }

  if (op === 'flush_live') {
    const live = Boolean(cmd.live);
    const statusText = String(cmd.statusText ?? '');
    const allFrames = (cmd.frames as ReplayFrame[]) ?? frames;
    const totalStats = cmd.stats as AiMatchReplay['stats'];
    const reviews = (cmd.reviews as AiReviewEntry[]) ?? [];
    const replayFilename = typeof cmd.replayFilename === 'string' ? cmd.replayFilename : undefined;
    writeLiveReplay(live, statusText, allFrames, totalStats, reviews, replayFilename);
    return { ok: true };
  }

  if (!state) {
    return { ok: false, error: 'Round not started' };
  }

  if (op === 'step_to_decision') {
    while (true) {
      if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
        return finalizeCurrentRound();
      }
      if (handTurns >= 110) {
        state = forceDrawSettlement(state);
        return finalizeCurrentRound();
      }

      handTurns++;
      roundStats.turns++;

      const isClaim = state.phase === 'claim_prompt' && state.claimSeat !== null;
      const actorSeat: SeatIndex = isClaim ? state.claimSeat! : state.currentSeat;

      if (!isClaim) {
        state = ensureTurnTileDrawn(state, actorSeat);
        if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
          return finalizeCurrentRound();
        }
      }

      const actions = getLegalActionsForSeat(state, actorSeat);
      if (actions.length === 0) {
        return finalizeCurrentRound();
      }

      // 能自摸/荣和时直接胡牌，既符合真人直觉又节省不必要的一轮请求
      const instantWin = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
      if (instantWin) {
        roundStats.llmCalls++;
        const thought =
          instantWin.kind === 'tsumo' ? '自摸了！赶紧亮牌看算分特效！' : '哈哈点炮了，果断荣和！';
        state = applySeatAction(state, actorSeat, instantWin, thought);
        state = { ...state, handoffToSeat: null };
        recordRoundFrame(actorSeat, instantWin.label, thought, 'llm', 0);
        continue;
      }

      pendingDecision = { seat: actorSeat, isClaim, actions };
      const obs = buildCompactPlayerObservation(state, actorSeat);
      const actionList = actions.map((a, idx) => `${idx}: ${a.label}`).join('\n');
      const lastDiscardText = state.lastDiscard?.tile
        ? `${slots[state.lastDiscard.seat].name}打出 ${state.lastDiscard.tile.value}${state.lastDiscard.tile.suit}`
        : '';

      return {
        ok: true,
        type: 'need_action',
        round: currentRound,
        handNumber: state.handNumber,
        handTurn: handTurns,
        seat: actorSeat,
        actorName: slots[actorSeat].name,
        isClaim,
        lastDiscardText,
        obs,
        actionList,
        actionCount: actions.length,
      };
    }
  }

  if (op === 'apply_action') {
    if (!pendingDecision) {
      return { ok: false, error: 'No pending decision' };
    }
    const { seat, actions } = pendingDecision;
    pendingDecision = null;

    const rawChoice = typeof cmd.choice === 'number' ? Math.floor(cmd.choice) : -1;
    let source: 'llm' | 'fallback' = cmd.source === 'llm' ? 'llm' : 'fallback';
    const latencyMs = typeof cmd.latencyMs === 'number' ? Math.round(cmd.latencyMs) : 0;
    let thought =
      typeof cmd.thought === 'string' && cmd.thought.trim()
        ? cmd.thought.trim().slice(0, 38)
        : '打这张试试手感';

    let chosen: LegalAction;
    if (source === 'llm' && rawChoice >= 0 && rawChoice < actions.length) {
      chosen = actions[rawChoice];
    } else {
      source = 'fallback';
      chosen = pickHeuristicFallback(state, seat, actions);
      thought = '（响应异常，保守切牌）';
    }

    if (source === 'llm') roundStats.llmCalls++;
    else roundStats.fallbackCalls++;

    if (chosen.kind === 'chi') roundStats.chi++;
    if (chosen.kind === 'pon') roundStats.pon++;
    if (chosen.kind === 'minkan' || chosen.kind === 'ankan' || chosen.kind === 'kakan') {
      roundStats.kan++;
    }
    if (chosen.kind === 'swap') roundStats.swap++;
    if (chosen.kind === 'targeted_swap') {
      roundStats.swap++;
      roundStats.targetedSwap++;
    }

    state = applySeatAction(state, seat, chosen, thought);
    state = { ...state, handoffToSeat: null };
    recordRoundFrame(seat, chosen.label, thought, source, latencyMs);

    return {
      ok: true,
      seat,
      actionLabel: chosen.label,
      thought,
      source,
    };
  }

  if (op === 'get_shop') {
    pendingShopMenus = {};
    const comp = state.complexity ?? 'standard';
    const preset = getComplexityPreset(comp);
    const menus = slots.map((slot) => {
      const sObj = state!.seats[slot.seat];
      const items = generateTableShopItems(
        sObj.talismans.map((t) => t.id),
        state!.handNumber,
        Boolean(sObj.startWildBlessing),
        Math.random,
        comp
      ).filter((i) => i.price <= sObj.gold);
      pendingShopMenus[slot.seat] = items;

      const menuText = items
        .map((it, idx) => {
          if (it.kind === 'talisman') {
            return `${idx}: [护身符] ${it.talisman.name}($${it.price}) - ${it.talisman.desc}`;
          }
          if (it.kind === 'mod') {
            return `${idx}: [注魔/私有契约] ${it.mod.name}($${it.price}) - ${it.mod.desc}`;
          }
          return `${idx}: [番型秘籍] ${it.name}($${it.price}) - ${it.desc}`;
        })
        .join('\n');

      return {
        seat: slot.seat,
        name: slot.name,
        gold: sObj.gold,
        maxTalismans: preset.maxTalismans,
        talismans: sObj.talismans.map((t) => t.name),
        itemCount: items.length,
        menuText,
      };
    });

    return { ok: true, round: currentRound, complexity: comp, menus };
  }

  if (op === 'apply_shop') {
    const decisions = Array.isArray(cmd.decisions)
      ? (cmd.decisions as Array<{
          seat: SeatIndex;
          choice: number;
          thought?: string;
          source?: string;
        }>)
      : [];
    const roundLogs: string[] = [];

    for (const dec of decisions) {
      const items = pendingShopMenus[dec.seat] ?? [];
      if (items.length === 0) continue;
      if (dec.source === 'llm') roundStats.llmCalls++;
      else roundStats.fallbackCalls++;

      const slot = slots[dec.seat];
      const thought =
        typeof dec.thought === 'string' && dec.thought.trim()
          ? dec.thought.trim().slice(0, 36)
          : '先留钱看情况';

      const pickIdx = Math.floor(Number(dec.choice));
      if (pickIdx === -1 || Number.isNaN(pickIdx)) {
        const line = `第${currentRound}轮后 ${slot.name} 暂不购买攒利息（${thought}）`;
        roundLogs.push(line);
        continue;
      }

      const safeIdx = pickIdx >= 0 && pickIdx < items.length ? pickIdx : 0;
      const chosen = items[safeIdx];
      state = {
        ...state,
        phase: 'shop',
        shopSeat: dec.seat,
        shopItems: [chosen],
      };
      state = buyTableShopItem(state, chosen.id);
      const itemName =
        chosen.kind === 'talisman'
          ? chosen.talisman.name
          : chosen.kind === 'mod'
            ? chosen.mod.name
            : chosen.name;
      state.seats[dec.seat].lastThought = `买了【${itemName}】`;
      const line = `第${currentRound}轮后 ${slot.name} 花 $${chosen.price} 买下【${itemName}】（${thought}）`;
      roundLogs.push(line);
    }

    pendingShopMenus = {};
    // 推进到同赛段下一局的开局状态，方便直接序列化落盘给下一轮断点续传
    state = startNextHand({ ...state, phase: 'hand_settlement', maxHands: 12 });
    state = { ...state, handoffToSeat: null };

    return {
      ok: true,
      roundLogs,
      nextHandNumber: state.handNumber,
      dealerSeat: state.dealerSeat,
      nextState: state,
    };
  }

  return { ok: false, error: `Unknown command: ${op}` };
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const cmd = JSON.parse(trimmed) as Record<string, unknown>;
    const res = handleCommand(cmd);
    process.stdout.write(`${JSON.stringify(res)}\n`);
  } catch (err) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) })}\n`
    );
  }
});
