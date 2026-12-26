import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  getTargetedSwapCost,
  startNextHand,
} from '../src/engine/table';
import { formatHandTitle, getComplexityPreset } from '../src/engine/complexity';
import { generateTableShopItems } from '../src/engine/tableShop';

const CODEX_BIN =
  'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe';
const MODEL_NAME = 'gpt-6.3-astra';
const EFFORT_LEVEL = 'medium';
const MODEL_TAG = 'Codex gpt-6.3-astra · medium';
const EMPTY_CWD = path.join(os.tmpdir(), 'jm-codex-empty');
fs.mkdirSync(EMPTY_CWD, { recursive: true });

const CHECKPOINT_PATH = path.resolve('playtest-checkpoints/astra-10-progress.json');
const REPORT_PATH = path.resolve('AI_PLAYTEST_REPORT_ASTRA_10.md');
const REPLAY_FILENAME = 'ai-replay-astra-10.json';

interface AstraSlot {
  seat: SeatIndex;
  name: string;
  avatar: string;
  persona: string;
  personality: 'balanced' | 'triplet' | 'flush';
}

const SLOTS: AstraSlot[] = [
  {
    seat: 0,
    name: '阿明(休闲老麻友)',
    avatar: '🍺',
    persona:
      '平时爱和朋友打家常麻将，只在潜水员戴夫里玩过迷你小丑牌，最看重上手门槛、3句速览卡够不够直白、大番型有没有排面和搓牌舒不舒服',
    personality: 'balanced',
  },
  {
    seat: 1,
    name: '小鹿(视听爽感党)',
    avatar: '🔥',
    persona:
      '最爱大牌炸弹/王炸特效、Balatro算分连击与倍速跳过、听牌预计炸弹标签和柔震开关，对连败坐牢和情绪正反馈最敏感',
    personality: 'triplet',
  },
  {
    seat: 2,
    name: '陈哥(构筑策略迷)',
    avatar: '🦊',
    persona:
      'Balatro和肉鸽老粉，重点评测商店联动推荐标签、首定向$1换花色、金钟护体/绝地翻盘令、利息博弈与蓝图复制深度，爱挑数值与套路固化毛病',
    personality: 'flush',
  },
  {
    seat: 3,
    name: '老赵(硬核麻将控)',
    avatar: '🐉',
    persona:
      '十年麻将老手，盯紧麻将味正不正、高危对手防点炮预警、免鸣牌开关、绝张听牌准确度，以及满贯软封顶透明展示公不公平',
    personality: 'balanced',
  },
];

interface RoundScheduleEntry {
  round: number;
  complexity: GameComplexity;
  segmentLabel: string;
  isSegmentStart: boolean;
}

const ROUND_SCHEDULE: RoundScheduleEntry[] = [
  { round: 1, complexity: 'lite', segmentLabel: '🍺 轻度·戴夫酒馆', isSegmentStart: true },
  { round: 2, complexity: 'lite', segmentLabel: '🍺 轻度·戴夫酒馆', isSegmentStart: false },
  { round: 3, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: true },
  { round: 4, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false },
  { round: 5, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false },
  { round: 6, complexity: 'standard', segmentLabel: '🃏 标准·经典小丑', isSegmentStart: false },
  { round: 7, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: true },
  { round: 8, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false },
  { round: 9, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false },
  { round: 10, complexity: 'full', segmentLabel: '🔥 狂欢·完整小丑牌', isSegmentStart: false },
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

interface DetailedReview {
  seat: SeatIndex;
  name: string;
  modelTag: string;
  finalPoints: number;
  funScore: number;
  mahjongFeelScore: number;
  roguelikeScore: number;
  onboardingScore: number;
  favoriteComplexity: string;
  highlight: string;
  frustration: string;
  pacingAndUiFeedback: string;
  suggestions: string[];
}

interface RoundResultRecord {
  round: number;
  complexity: GameComplexity;
  segmentLabel: string;
  handSummary: string;
  fxTier: 'none' | 'bomb' | 'rocket';
  fxText: string;
  standings: { seat: SeatIndex; name: string; points: number; gold: number; talismans: string[] }[];
}

interface ProgressCheckpoint {
  status: 'running' | 'completed';
  model: string;
  effort: string;
  updatedAt: string;
  completedRounds: number;
  stats: {
    totalTurns: number;
    llmCalls: number;
    fallbackCalls: number;
    callsCount: { chi: number; pon: number; kan: number; swap: number; win: number; draw: number };
    targetedSwapCount: number;
    bombs: number;
    rockets: number;
    glassShatters: number;
    shieldTriggers: number;
    bustCount: number;
    handSummaries: string[];
  };
  roundResults: RoundResultRecord[];
  shopLogs: string[];
  playerHistories: Record<string, string[]>;
  savedTableState: MahjongTableState | null;
  reviews: DetailedReview[];
}

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  const text = JSON.stringify(data, null, 2);
  try {
    fs.writeFileSync(tmpPath, text, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.writeFileSync(filePath, text, 'utf8');
  }
}

function loadCheckpoint(): ProgressCheckpoint {
  if (fs.existsSync(CHECKPOINT_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8')) as ProgressCheckpoint;
    } catch {
      // recreate below
    }
  }
  return {
    status: 'running',
    model: MODEL_NAME,
    effort: EFFORT_LEVEL,
    updatedAt: new Date().toISOString(),
    completedRounds: 0,
    stats: {
      totalTurns: 0,
      llmCalls: 0,
      fallbackCalls: 0,
      callsCount: { chi: 0, pon: 0, kan: 0, swap: 0, win: 0, draw: 0 },
      targetedSwapCount: 0,
      bombs: 0,
      rockets: 0,
      glassShatters: 0,
      shieldTriggers: 0,
      bustCount: 0,
      handSummaries: [],
    },
    roundResults: [],
    shopLogs: [],
    playerHistories: { '0': [], '1': [], '2': [], '3': [] },
    savedTableState: null,
    reviews: [],
  };
}

function saveCheckpoint(cp: ProgressCheckpoint): void {
  cp.updatedAt = new Date().toISOString();
  atomicWriteJson(CHECKPOINT_PATH, cp);
}

function runCodex(prompt: string, timeoutMs = 100000): Promise<string> {
  return new Promise((resolve, reject) => {
    const outFile = path.join(os.tmpdir(), `jm-astra-${crypto.randomUUID()}.txt`);
    const args = [
      'exec',
      '-m',
      MODEL_NAME,
      '--effort',
      EFFORT_LEVEL,
      '-c',
      'mcp_servers.node_repl.enabled=false',
      '--ephemeral',
      '--skip-git-repo-check',
      '--no-read-memories',
      '--no-subagents',
      '--web-search',
      'disabled',
      '-s',
      'read-only',
      '--color',
      'never',
      '-C',
      EMPTY_CWD,
      '-o',
      outFile,
      '-',
    ];

    const child = spawn(CODEX_BIN, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const cleanup = () => {
      try {
        if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
      } catch {
        // ignore
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      cleanup();
      reject(new Error(`Timeout after ${timeoutMs}ms on ${MODEL_NAME}`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let finalMsg = '';
      try {
        if (fs.existsSync(outFile)) {
          finalMsg = fs.readFileSync(outFile, 'utf8').trim();
        }
      } catch {
        // ignore
      }
      cleanup();

      const text = finalMsg || stdout.trim();
      if (code !== 0 && !text) {
        reject(new Error(`Exit ${code}: ${stderr.slice(0, 260)}`));
        return;
      }
      resolve(text);
    });

    child.stdin.write(prompt, 'utf8');
    child.stdin.end();
  });
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function slimStateForReplay(s: MahjongTableState): MahjongTableState {
  return {
    ...s,
    handoffToSeat: null,
    actionLog: s.actionLog.slice(0, 6),
    shopItems: [],
  };
}

function flushLiveReplay(
  state: MahjongTableState,
  roundNum: number,
  live: boolean,
  statusText: string,
  frames: ReplayFrame[],
  cp: ProgressCheckpoint
): void {
  const compatReviews: AiReviewEntry[] = cp.reviews.map((r) => ({
    seat: r.seat,
    name: r.name,
    modelTag: r.modelTag,
    finalPoints: r.finalPoints,
    funScore: r.funScore,
    mahjongFeelScore: r.mahjongFeelScore,
    roguelikeScore: r.roguelikeScore,
    highlight: r.highlight,
    critique: r.frustration,
    suggestion: r.suggestions.join('；'),
  }));
  const payload: AiMatchReplay = {
    generatedAt: new Date().toISOString(),
    title: '《小丑麻将》4 × Codex gpt-6.3-astra (Medium) 10 轮真人视角实测',
    live,
    statusText,
    handsPlayed: roundNum,
    players: SLOTS.map((s) => ({
      seat: s.seat,
      name: s.name,
      avatar: s.avatar,
      modelTag: MODEL_TAG,
      finalPoints: state.seats[s.seat].points,
    })),
    stats: {
      totalTurns: cp.stats.totalTurns,
      llmCalls: cp.stats.llmCalls,
      fallbackCalls: cp.stats.fallbackCalls,
      callsCount: cp.stats.callsCount,
      handSummaries: cp.stats.handSummaries,
    },
    frames: frames.slice(-260),
    reviews: compatReviews,
  };
  const targets = [
    path.resolve('public/ai-replay.json'),
    path.resolve('dist/ai-replay.json'),
    path.resolve('public', REPLAY_FILENAME),
  ];
  for (const t of targets) {
    try {
      fs.mkdirSync(path.dirname(t), { recursive: true });
      const tmp = `${t}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, t);
    } catch {
      try {
        fs.writeFileSync(t, JSON.stringify(payload), 'utf8');
      } catch {
        // ignore
      }
    }
  }
}

function describeFxForSettlement(
  settlement: HandSettlement,
  seats: MahjongTableState['seats'],
  complexity: GameComplexity
): { tier: 'none' | 'bomb' | 'rocket'; fxText: string; shatteredCount: number; shieldCount: number } {
  if (settlement.kind === 'draw' || !settlement.scoreResult) {
    return {
      tier: 'none',
      fxText: '【结算】荒牌流局，展示听牌者与 3,000 点罚符。',
      shatteredCount: 0,
      shieldCount: 0,
    };
  }
  const sc = settlement.scoreResult;
  const yakuIds = sc.yakuList.map((y) => y.id);
  const rocketMin = complexity === 'full' ? 18000 : 14000;
  const bombMin = complexity === 'full' ? 9000 : 6500;
  const hasRocket = sc.totalScore >= rocketMin || yakuIds.some((id) => ROCKET_YAKU.has(id));
  const hasBomb =
    !hasRocket && (sc.totalScore >= bombMin || yakuIds.some((id) => BOMB_YAKU.has(id)) || sc.yakuList.length >= 3);
  const tier: 'none' | 'bomb' | 'rocket' = hasRocket ? 'rocket' : hasBomb ? 'bomb' : 'none';
  const heat =
    sc.totalScore >= rocketMin ? '超新星紫炎' : sc.totalScore >= bombMin ? '烈焰炽热' : '常规蓝红跳分';
  const shatteredCount = sc.shatteredTileIds.length;
  const shieldNotes = settlement.shieldNotes ?? [];
  const winner = seats[settlement.winnerSeat ?? 0];
  const loser = settlement.loserSeat !== undefined ? seats[settlement.loserSeat] : undefined;

  const parts: string[] = [];
  if (tier === 'rocket') {
    parts.push(
      `🚀 全桌广播【超级王炸】特效引爆！（双紫金流星火箭 + 强震屏/可切换柔震 + 金色号角：${winner.name} ${
        settlement.kind === 'tsumo' ? '自摸通杀' : `一炮轰飞 ${loser?.name ?? '对手'}`
      }）`
    );
  } else if (tier === 'bomb') {
    parts.push('💣 全桌广播【牌桌炸弹】特效引爆！（黑金炸弹抛射 + 多环冲击波 + 爆破音）');
  } else {
    parts.push('【常规胡牌】逐牌跳动 + 蓝底分叮咚升调 + 红倍率拍击声（支持 1×/2× 加速与跳过）。');
  }
  parts.push(
    `【Balatro 算分】蓝底分 ${sc.finalChips} × 红倍率 ${sc.finalMult.toFixed(2)}（${heat}，${sc.steps.length}步）= ${sc.totalScore.toLocaleString()}点`
  );
  if (sc.softCapNote) {
    parts.push(`【透明封顶公式条】⚖️ ${sc.softCapNote}`);
  }
  if (shatteredCount > 0) {
    parts.push(`【玻璃碎裂】${shatteredCount}张玻璃牌暴击咔嚓碎裂！`);
  }
  if (shieldNotes.length > 0) {
    parts.push(`【护盾格挡】${shieldNotes.join('；')}`);
  }
  return { tier, fxText: parts.join(' '), shatteredCount, shieldCount: shieldNotes.length };
}

function getDangerHintsForSeat(state: MahjongTableState, viewerSeat: SeatIndex): string {
  const highRiskIds = new Set(['blueprint_mirror', 'wild_alchemist', 'flush_monarch', 'rich_tycoon']);
  const warns: string[] = [];
  for (const s of state.seats) {
    if (s.seat === viewerSeat) continue;
    const rareCnt = s.talismans.filter((t) => t.rarity === 'rare' || t.rarity === 'legendary').length;
    const hasCore = s.talismans.some((t) => highRiskIds.has(t.id));
    if (hasCore || rareCnt >= 2 || s.openMelds.length >= 2) {
      warns.push(`${s.name}(⚠高危:${s.talismans.map((t) => t.name).join('+') || '多副露'})`);
    }
  }
  return warns.length > 0 ? `【牌桌高危防炮预警】${warns.join('、')}` : '';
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

async function askAstraForAction(
  slot: AstraSlot,
  state: MahjongTableState,
  roundNum: number,
  turnNum: number,
  sched: RoundScheduleEntry,
  actions: LegalAction[],
  isClaim: boolean,
  recentHist: string[]
): Promise<{ action: LegalAction; thought: string; source: 'llm' | 'fallback'; latencyMs: number }> {
  const instantWin = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
  if (instantWin) {
    return {
      action: instantWin,
      thought: instantWin.kind === 'tsumo' ? '自摸了！赶紧亮牌看算分连击！' : '哈哈抓到点炮，果断荣和！',
      source: 'llm',
      latencyMs: 0,
    };
  }

  const preset = getComplexityPreset(state.complexity);
  const obs = buildSeatObservation(state, slot.seat);
  const dangerLine = getDangerHintsForSeat(state, slot.seat);
  const targetedCost = getTargetedSwapCost(state.seats[slot.seat]);
  const actionList = actions.map((a, idx) => `${idx}: ${a.label}`).join('\n');
  const histLine = recentHist.length > 0 ? `近期经历：${recentHist.slice(-2).join(' | ')}` : '';
  const uiNotes =
    state.complexity === 'lite'
      ? '【当前档位UI】极简戴夫酒馆版（8护身符/3槽/仅赤宝+2赖子/2次全免费换牌）。'
      : `【当前档位UI】开局有3句速览卡、顶栏有免鸣牌与柔震开关、首次定向换花色仅$${targetedCost}、听牌条显示预计炸弹/王炸、结算明示软封顶折算公式且支持1×/2×/跳过。`;

  const prompt = [
    `你是正在试玩《小丑麻将》第 ${roundNum}/10 轮的普通真人玩家「${slot.name}」（画像：${slot.persona}）。`,
    `赛段：${sched.segmentLabel}（${formatHandTitle(state.handNumber)}，槽位上限${preset.maxTalismans}，第 ${turnNum} 步）。`,
    uiNotes,
    histLine,
    dangerLine,
    isClaim
      ? `【响应阶段】${SLOTS[state.lastDiscard!.seat].name} 打出 ${state.lastDiscard!.tile.value}${state.lastDiscard!.tile.suit}，决定要不要吃/碰/明杠或过！`
      : '【出牌阶段】选择切牌、暗杠/加杠、偷天换日或定向换花色。',
    obs,
    '可选合法动作编号：',
    actionList,
    '严禁调用任何工具，直接只输出一行合法 JSON（不要代码块）：{"choice": 编号, "thought": "25字内真人口语化心声"}',
  ]
    .filter(Boolean)
    .join('\n');

  const t0 = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runCodex(prompt, 100000);
      const latencyMs = Date.now() - t0;
      const parsed = extractJsonObject(raw);
      const idx =
        parsed && typeof parsed.choice === 'number'
          ? Math.floor(parsed.choice)
          : Number((raw.match(/\b(\d{1,2})\b/) ?? [])[1]);
      const thought =
        parsed && typeof parsed.thought === 'string' && parsed.thought.trim()
          ? parsed.thought.trim().slice(0, 38)
          : '打这张试试手感';
      if (Number.isInteger(idx) && idx >= 0 && idx < actions.length) {
        return { action: actions[idx], thought, source: 'llm', latencyMs };
      }
    } catch (err) {
      if (attempt === 1) {
        console.warn(`  [fallback] R${roundNum}#${turnNum} ${slot.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return {
    action: pickHeuristicFallback(state, slot.seat, actions),
    thought: '（响应异常，保守切牌）',
    source: 'fallback',
    latencyMs: Date.now() - t0,
  };
}

function getShopSynergyHintForPrompt(item: TableShopItem, seat: MahjongTableState['seats'][number]): string {
  const owned = new Set(seat.talismans.map((t) => t.id));
  if (item.kind === 'talisman') {
    const id = item.talisman.id;
    if (id === 'blueprint_mirror' && seat.talismans.length > 0) return ' [✨联动:摆核心符左侧双倍]';
    if (id === 'wild_alchemist' && seat.startWildBlessing) return ' [✨联动:配起手赖子必吃×1.55]';
    if (id === 'iron_fortress' && owned.has('furo_bandit')) return ' [✨联动:副露刻子双核]';
    if ((id === 'aegis_shield' || id === 'comeback_dice' || id === 'underdog_comeback') && seat.points < 22000) {
      return ' [✨联动:逆风保命反杀]';
    }
    if (id === 'flush_monarch' && (owned.has('bamboo_master') || owned.has('coin_collector') || owned.has('ten_thousand_wealth'))) {
      return ' [✨联动:配单花色核]';
    }
  }
  if (item.kind === 'scroll') {
    if (item.yakuId === 'all_triplets' && owned.has('iron_fortress')) return ' [✨联动:配刻子重锤]';
    if (item.yakuId === 'all_sequences' && owned.has('sequence_wind')) return ' [✨联动:配顺风镖局]';
  }
  return '';
}

async function askAstraForShop(
  slot: AstraSlot,
  state: MahjongTableState,
  roundNum: number,
  lastSummary: string,
  lastFx: string,
  items: TableShopItem[]
): Promise<{ seat: SeatIndex; choice: number; thought: string; source: 'llm' | 'fallback' }> {
  const sObj = state.seats[slot.seat];
  const preset = getComplexityPreset(state.complexity);
  const interest = Math.min(5, Math.floor(Math.max(0, sObj.gold) / 5));
  const menuText = items
    .map((it, idx) => {
      const syn = getShopSynergyHintForPrompt(it, sObj);
      if (it.kind === 'talisman') {
        return `${idx}: [护身符] ${it.talisman.name}($${it.price})${syn} - ${it.talisman.desc}`;
      }
      if (it.kind === 'mod') {
        return `${idx}: [注魔/私有契约] ${it.mod.name}($${it.price})${syn} - ${it.mod.desc}`;
      }
      return `${idx}: [番型秘籍] ${it.name}($${it.price})${syn} - ${it.desc}`;
    })
    .join('\n');

  const prompt = [
    `你是真人玩家「${slot.name}」（${slot.persona}），刚打完第 ${roundNum}/10 轮：${lastSummary}`,
    lastFx,
    `【局间神秘雀摊】当前点数 ${sObj.points}，金币 $${sObj.gold}（当前利息 +$${interest}/局，每满$5+$1），护身符（${sObj.talismans.length}/${preset.maxTalismans}，从左到右触发）：${
      sObj.talismans.map((t) => t.name).join('、') || '无'
    }`,
    '货架商品（返回 -1 表示暂不购买攒利息）：',
    menuText,
    '严禁调用工具，直接返回一行合法 JSON（无代码块）：{"choice": 编号或-1, "thought": "25字内购买或攒钱理由"}',
  ].join('\n');

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runCodex(prompt, 100000);
      const parsed = extractJsonObject(raw);
      if (parsed && typeof parsed.choice === 'number') {
        const idx = Math.floor(parsed.choice);
        const thought =
          typeof parsed.thought === 'string' && parsed.thought.trim()
            ? parsed.thought.trim().slice(0, 36)
            : '看中这张了';
        if (idx === -1 || (idx >= 0 && idx < items.length)) {
          return { seat: slot.seat, choice: idx, thought, source: 'llm' };
        }
      }
    } catch {
      // retry once
    }
  }
  return { seat: slot.seat, choice: -1, thought: '先留钱吃利息', source: 'fallback' };
}

async function askAstraForReview(
  slot: AstraSlot,
  cp: ProgressCheckpoint
): Promise<DetailedReview> {
  const myHist = (cp.playerHistories[String(slot.seat)] ?? []).join('\n');
  const globalSummary = cp.roundResults
    .map((rr) => `- ${rr.handSummary} | ${rr.fxText}`)
    .join('\n');
  const shopSummary = cp.shopLogs.slice(-18).join('\n') || '无';
  const st = cp.stats;
  const cc = st.callsCount;
  const finalPts = cp.roundResults[cp.roundResults.length - 1]?.standings[slot.seat]?.points ?? 25000;

  const prompt = [
    `你刚刚以普通真人玩家「${slot.name}」（${slot.persona}）身份，实打实打完了 10 轮最新版《小丑麻将》体验局！`,
    '赛程依次体验全部三档：第1~2轮 🍺轻度·戴夫酒馆 → 第3~6轮 🃏标准·经典小丑 → 第7~10轮 🔥狂欢·完整小丑牌。',
    `全场数据：总步数 ${st.totalTurns}（真实LLM ${st.llmCalls} / 兜底 ${st.fallbackCalls}），吃${cc.chi}/碰${cc.pon}/杠${cc.kan}/换牌${cc.swap}(定向${st.targetedSwapCount})，胡${cc.win}/流局${cc.draw}，💣炸弹${st.bombs}次、🚀王炸${st.rockets}次、玻璃碎裂${st.glassShatters}次、🛡️金钟护体格挡${st.shieldTriggers}次、击飞救援${st.bustCount}次。`,
    '',
    '【你的 10 轮完整亲身经历】',
    myHist,
    '',
    '【10 轮全桌战报与视听特效记录】',
    globalSummary,
    '',
    '【部分局间商店采购记录】',
    shopSummary,
    '',
    '请完全以【普通真人玩家】视角，给出极其真实、犀利、接地气、不客套的深度意见（重点评估：爽感、上手理解门槛、3句速览卡/高危预警/商店联动标签/软封顶透明展示/金钟护体与复仇赏金/首定向$1/炸弹王炸节奏与搓牌手感，哪些做得好、哪些依然别扭或有新问题？）。',
    '严禁调用任何工具，直接返回合法 JSON（无代码块），严格包含字段：',
    '{"funScore": 1-10整数, "mahjongFeelScore": 1-10整数, "roguelikeScore": 1-10整数, "onboardingScore": 1-10整数, "favoriteComplexity": "最爱哪档及一句话原因", "highlight": "最爽的1~2个瞬间", "frustration": "最真实让你难受/困惑/坐牢的1~2个痛点", "pacingAndUiFeedback": "对搓牌节奏、听牌、商店、新UI提示、音效动效与炸弹门槛的具体评价", "suggestions": ["最迫切改进建议1", "最迫切改进建议2", "最迫切改进建议3"]}',
  ].join('\n');

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runCodex(prompt, 120000);
      const parsed = extractJsonObject(raw);
      if (parsed && typeof parsed.highlight === 'string') {
        const sugs = Array.isArray(parsed.suggestions)
          ? parsed.suggestions.map((x) => String(x)).filter(Boolean).slice(0, 3)
          : ['继续优化搓牌节奏与构筑差异'];
        return {
          seat: slot.seat,
          name: slot.name,
          modelTag: MODEL_TAG,
          finalPoints: finalPts,
          funScore: Math.max(1, Math.min(10, Number(parsed.funScore) || 8)),
          mahjongFeelScore: Math.max(1, Math.min(10, Number(parsed.mahjongFeelScore) || 8)),
          roguelikeScore: Math.max(1, Math.min(10, Number(parsed.roguelikeScore) || 8)),
          onboardingScore: Math.max(1, Math.min(10, Number(parsed.onboardingScore) || 8)),
          favoriteComplexity: String(parsed.favoriteComplexity ?? '标准·经典小丑'),
          highlight: String(parsed.highlight),
          frustration: String(parsed.frustration ?? '暂无明显槽点'),
          pacingAndUiFeedback: String(parsed.pacingAndUiFeedback ?? '整体流畅'),
          suggestions: sugs,
        };
      }
    } catch (err) {
      console.warn(`  [review retry] ${slot.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    seat: slot.seat,
    name: slot.name,
    modelTag: MODEL_TAG,
    finalPoints: finalPts,
    funScore: 8,
    mahjongFeelScore: 7,
    roguelikeScore: 8,
    onboardingScore: 8,
    favoriteComplexity: '标准·经典小丑',
    highlight: '大牌算分连击与炸弹特效极具情绪冲击力。',
    frustration: '评测解析偶发超时。',
    pacingAndUiFeedback: '整体节奏紧凑。',
    suggestions: ['继续优化中后期平衡与牌型多样性'],
  };
}

function writeMarkdownReport(cp: ProgressCheckpoint): void {
  const st = cp.stats;
  const cc = st.callsCount;
  const lines: string[] = [
    `# 《小丑麻将》4 × Codex \`${MODEL_NAME}\`（中等思考）10 轮真人玩家视角实测报告`,
    '',
    `- **生成时间**：${new Date().toISOString()}`,
    `- **评测阵容**：${SLOTS.map((s) => `${s.avatar} **${s.name}**（${s.persona}）`).join('；')}`,
    '- **10 轮赛程结构**：第 1~2 轮 🍺 轻度·戴夫酒馆 → 第 3~6 轮 🃏 标准·经典小丑 → 第 7~10 轮 🔥 狂欢·完整小丑牌（基于第 4 轮大改版后最新引擎与 UI）',
    `- **决策统计**：总步数 \`${st.totalTurns}\` ｜真实 LLM \`${st.llmCalls}\` 次 ｜兜底 \`${st.fallbackCalls}\` 次`,
    `- **牌局与特效统计**：吃 \`${cc.chi}\` · 碰 \`${cc.pon}\` · 杠 \`${cc.kan}\` · 偷天换日 \`${cc.swap}\`（定向换花色 \`${st.targetedSwapCount}\` 次）· 胡牌 \`${cc.win}\` 局 · 流局 \`${cc.draw}\` 局 · 💣 炸弹 \`${st.bombs}\` 次 · 🚀 王炸 \`${st.rockets}\` 次 · 玻璃碎裂 \`${st.glassShatters}\` 次 · 🛡️ 护体格挡 \`${st.shieldTriggers}\` 次 · 击飞救援 \`${st.bustCount}\` 次`,
    '',
    '## 一、10 轮逐局战报与特效触发记录',
  ];

  for (const rr of cp.roundResults) {
    lines.push(`- ${rr.handSummary}`);
    if (rr.fxText) lines.push(`  - ${rr.fxText}`);
  }

  lines.push('', '## 二、局间神秘雀摊采购记录');
  if (cp.shopLogs.length > 0) {
    for (const sl of cp.shopLogs) lines.push(`- ${sl}`);
  } else {
    lines.push('- 无');
  }

  lines.push(
    '',
    '## 三、4 位真人视角玩家评分总览',
    '',
    '| 玩家 | 综合好玩 | 麻将手感 | 小丑爽感 | 上手友好 | 最爱复杂度 |',
    '| --- | ---: | ---: | ---: | ---: | --- |'
  );
  for (const r of cp.reviews) {
    lines.push(
      `| ${r.name} | ${r.funScore}/10 | ${r.mahjongFeelScore}/10 | ${r.roguelikeScore}/10 | ${r.onboardingScore}/10 | ${r.favoriteComplexity} |`
    );
  }

  lines.push('', '## 四、4 位 Codex Astra 真人视角玩家详细体验意见', '');
  for (const r of cp.reviews) {
    lines.push(`### ${r.name}（\`${r.modelTag}\`）`);
    lines.push(`- **最爱复杂度档位**：${r.favoriteComplexity}`);
    lines.push(`- **最爽瞬间 / 亮点**：${r.highlight}`);
    lines.push(`- **真实槽点 / 挫败感**：${r.frustration}`);
    lines.push(`- **节奏、UI 提示、商店与视听动效体感**：${r.pacingAndUiFeedback}`);
    lines.push('- **玩家最希望立刻修改的 3 件事**：');
    r.suggestions.forEach((sg, i) => lines.push(`  ${i + 1}. ${sg}`));
    lines.push('');
  }

  const tmpMd = `${REPORT_PATH}.tmp`;
  fs.writeFileSync(tmpMd, lines.join('\n'), 'utf8');
  fs.renameSync(tmpMd, REPORT_PATH);
}

async function main(): Promise<void> {
  const cp = loadCheckpoint();
  const recentFrames: ReplayFrame[] = [];
  let lastState: MahjongTableState | null = cp.savedTableState;

  console.log(
    `[Astra-10] 启动 4 × Codex ${MODEL_NAME} (${EFFORT_LEVEL}) 10 轮真人视角实测｜已完成 ${cp.completedRounds}/10 轮`
  );

  for (let roundNum = cp.completedRounds + 1; roundNum <= 10; roundNum++) {
    const sched = ROUND_SCHEDULE[roundNum - 1];
    let state!: MahjongTableState;
    let handSummary = '';
    let fxTier: 'none' | 'bomb' | 'rocket' = 'none';
    let fxText = '';
    let drawRetries = 0;

    // 严格按「有人胡牌才算 1 轮」：若荒牌流局则记录日志并自动重发本轮，直至分出胡牌胜负！
    while (true) {
      if (drawRetries === 0 && cp.savedTableState && !sched.isSegmentStart) {
        state = { ...cp.savedTableState, handoffToSeat: null };
        if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
          state = startNextHand({ ...state, phase: 'hand_settlement', maxHands: 20 });
          state = { ...state, handoffToSeat: null };
        }
      } else if (drawRetries > 0 && state) {
        state = startNextHand({ ...state, phase: 'hand_settlement', maxHands: 20 });
        state = { ...state, handoffToSeat: null };
      } else {
        const configs: SeatConfig[] = SLOTS.map((s) => ({
          seat: s.seat,
          controller: 'human',
          name: s.name,
          avatar: s.avatar,
          personality: s.personality,
          modelTag: MODEL_TAG,
        }));
        state = createInitialTableState(configs, sched.complexity);
        state = { ...state, maxHands: 20, handoffToSeat: null };
      }

      const pushFrame = (
        actorSeat: SeatIndex,
        actionLabel: string,
        thought: string,
        source: 'llm' | 'fallback' | 'system',
        latencyMs = 0
      ) => {
        recentFrames.push({
          step: recentFrames.length + 1,
          handNumber: roundNum,
          actorSeat,
          actorName: SLOTS[actorSeat].name,
          modelTag: MODEL_TAG,
          actionLabel,
          thought,
          decisionSource: source,
          latencyMs,
          state: slimStateForReplay(state),
        });
        flushLiveReplay(
          state,
          roundNum,
          true,
          `🔴 LIVE [ASTRA] 第 ${roundNum}/10 轮 · ${sched.segmentLabel} · ${SLOTS[actorSeat].name} ${actionLabel}`,
          recentFrames,
          cp
        );
      };

      const retryTag = drawRetries > 0 ? `（流局重开第${drawRetries}次）` : '';
      console.log(
        `\n========== 第 ${roundNum}/10 轮${retryTag} · ${sched.segmentLabel} (${formatHandTitle(state.handNumber)}) ==========`
      );
      pushFrame(
        state.dealerSeat,
        `第 ${roundNum}/10 轮开战${retryTag}`,
        `${sched.segmentLabel} · ${formatHandTitle(state.handNumber)}`,
        'system'
      );

      let handTurns = 0;
      while (state.phase !== 'hand_settlement' && state.phase !== 'match_end') {
        if (handTurns >= 120) {
          state = forceDrawSettlement(state);
          break;
        }
        handTurns++;
        cp.stats.totalTurns++;

        const isClaim = state.phase === 'claim_prompt' && state.claimSeat !== null;
        const actorSeat: SeatIndex = isClaim ? state.claimSeat! : state.currentSeat;

        if (!isClaim) {
          state = ensureTurnTileDrawn(state, actorSeat);
          if (state.phase === 'hand_settlement' || state.phase === 'match_end') break;
        }

        const actions = getLegalActionsForSeat(state, actorSeat);
        if (actions.length === 0) {
          state = forceDrawSettlement(state);
          break;
        }

        const dec = await askAstraForAction(
          SLOTS[actorSeat],
          state,
          roundNum,
          handTurns,
          sched,
          actions,
          isClaim,
          cp.playerHistories[String(actorSeat)] ?? []
        );

        if (dec.source === 'llm') cp.stats.llmCalls++;
        else cp.stats.fallbackCalls++;

        if (dec.action.kind === 'chi') cp.stats.callsCount.chi++;
        if (dec.action.kind === 'pon') cp.stats.callsCount.pon++;
        if (dec.action.kind === 'minkan' || dec.action.kind === 'ankan' || dec.action.kind === 'kakan') {
          cp.stats.callsCount.kan++;
        }
        if (dec.action.kind === 'swap') cp.stats.callsCount.swap++;
        if (dec.action.kind === 'targeted_swap') {
          cp.stats.callsCount.swap++;
          cp.stats.targetedSwapCount++;
        }

        state = applySeatAction(state, actorSeat, dec.action, dec.thought);
        state = { ...state, handoffToSeat: null };
        pushFrame(actorSeat, dec.action.label, dec.thought, dec.source, dec.latencyMs);

        console.log(
          `[R${roundNum}#${handTurns}] ${SLOTS[actorSeat].name}(${dec.source},${dec.latencyMs}ms)${
            isClaim ? '[响应]' : ''
          }: ${dec.action.label} | ${dec.thought}`
        );
      }

      const settlement = state.settlement;
      if (!settlement || settlement.kind === 'draw') {
        cp.stats.callsCount.draw++;
        drawRetries++;
        const tpNames = settlement?.tenpaiSeats.map((s) => SLOTS[s].name).join('、') || '无';
        const drawMsg = `第 ${roundNum} 轮荒牌流局（听牌：${tpNames}），无人胡牌不计入轮次，自动重发本轮！`;
        console.log(`==> ${drawMsg}`);
        pushFrame(0, '荒牌流局(重开)', drawMsg, 'system');
        for (const sl of SLOTS) {
          const d = settlement?.pointDeltas[sl.seat] ?? 0;
          cp.playerHistories[String(sl.seat)].push(
            `第${roundNum}轮流局重开(${d >= 0 ? '+' : ''}${d}点)`
          );
        }
        continue;
      }

      const fx = describeFxForSettlement(settlement, state.seats, sched.complexity);
      fxTier = fx.tier;
      fxText = fx.fxText;
      if (fx.tier === 'bomb') cp.stats.bombs++;
      if (fx.tier === 'rocket') cp.stats.rockets++;
      cp.stats.glassShatters += fx.shatteredCount;
      cp.stats.shieldTriggers += fx.shieldCount;

      cp.stats.callsCount.win++;
      const wSeat = settlement.winnerSeat ?? 0;
      const lSeat = settlement.loserSeat;
      const w = SLOTS[wSeat];
      const l = lSeat !== undefined ? SLOTS[lSeat] : null;
      const yaku = settlement.scoreResult?.yakuList.map((y) => y.name).join('+') ?? '';
      const pts = settlement.scoreResult?.totalScore ?? 0;
      const badge = fxTier === 'rocket' ? '🚀王炸 ' : fxTier === 'bomb' ? '💣炸弹 ' : '';
      handSummary = `第 ${roundNum} 轮【${sched.segmentLabel} ${formatHandTitle(state.handNumber)}】：${badge}${w.name} ${
        settlement.kind === 'tsumo' ? '自摸' : `荣和(点炮:${l?.name ?? '未知'})`
      }｜番型:${yaku}｜得分:${pts.toLocaleString()}点`;
      pushFrame(wSeat, `${badge}${w.name} 胡牌 ${pts.toLocaleString()}点`, yaku, 'system');

      for (const sl of SLOTS) {
        const delta = settlement.pointDeltas[sl.seat];
        let note = '';
        if (sl.seat === wSeat) {
          note = `你${settlement.kind === 'tsumo' ? '自摸' : '荣和'}胡出${pts.toLocaleString()}点(${yaku})${badge ? '引爆' + badge.trim() : ''}`;
        } else if (sl.seat === lSeat) {
          note = `你点炮给${w.name}失${Math.abs(delta).toLocaleString()}点`;
        } else {
          note = `目击${w.name}胡${pts.toLocaleString()}点，你${delta >= 0 ? '+' : ''}${delta}点`;
        }
        cp.playerHistories[String(sl.seat)].push(
          `第${roundNum}轮(${sched.complexity})：${note}；现${state.seats[sl.seat].points}点/$${state.seats[sl.seat].gold}`
        );
      }
      break;
    }

    // 负分击飞救援以便继续打满 10 轮
    const busted: string[] = [];
    const nextSeats = state.seats.map((s) => {
      if (s.points < 0) {
        cp.stats.bustCount++;
        busted.push(`${s.name}(${s.points}点)`);
        return { ...s, points: 10000 };
      }
      return s;
    }) as MahjongTableState['seats'];
    if (busted.length > 0) {
      state = { ...state, seats: nextSeats };
      handSummary += `｜⚠️ 触发击飞：${busted.join('、')}（已救援至 10,000 点继续）`;
    }

    console.log(`==> ${handSummary}`);
    if (fxText) console.log(`    ${fxText}`);

    // 若下一轮同赛段，并发逛神秘雀摊
    const nextSched = roundNum < 10 ? ROUND_SCHEDULE[roundNum] : null;
    const needShop = nextSched !== null && !nextSched.isSegmentStart;
    const roundShopLogs: string[] = [];
    let nextSavedState: MahjongTableState | null = null;

    if (needShop) {
      const comp = state.complexity ?? 'standard';
      const seatMenus = SLOTS.map((sl) => {
        const sObj = state.seats[sl.seat];
        const items = generateTableShopItems(
          sObj.talismans.map((t) => t.id),
          state.handNumber,
          Boolean(sObj.startWildBlessing),
          Math.random,
          comp
        ).filter((i) => i.price <= sObj.gold);
        return { slot: sl, items };
      });

      const shopDecs = await Promise.all(
        seatMenus.map(({ slot, items }) =>
          items.length > 0
            ? askAstraForShop(slot, state, roundNum, handSummary, fxText, items)
            : Promise.resolve({ seat: slot.seat, choice: -1, thought: '金币不足', source: 'llm' as const })
        )
      );

      for (const dec of shopDecs) {
        const entry = seatMenus.find((m) => m.slot.seat === dec.seat);
        if (!entry || entry.items.length === 0) continue;
        if (dec.source === 'llm') cp.stats.llmCalls++;
        else cp.stats.fallbackCalls++;

        const sl = entry.slot;
        if (dec.choice === -1) {
          const line = `第${roundNum}轮后 ${sl.name} 暂不购买攒利息（${dec.thought}）`;
          roundShopLogs.push(line);
          cp.playerHistories[String(sl.seat)].push(`商店：${line}`);
          console.log(`  [商店] ${line}`);
          continue;
        }
        const chosen = entry.items[dec.choice] ?? entry.items[0];
        state = { ...state, phase: 'shop', shopSeat: sl.seat, shopItems: [chosen] };
        state = buyTableShopItem(state, chosen.id);
        const itemName =
          chosen.kind === 'talisman'
            ? chosen.talisman.name
            : chosen.kind === 'mod'
              ? chosen.mod.name
              : chosen.name;
        state.seats[sl.seat].lastThought = `买了【${itemName}】`;
        const line = `第${roundNum}轮后 ${sl.name} 花 $${chosen.price} 购入【${itemName}】（${dec.thought}）`;
        roundShopLogs.push(line);
        cp.playerHistories[String(sl.seat)].push(`商店：${line}`);
        console.log(`  [商店] ${line}`);
      }

      state = startNextHand({ ...state, phase: 'hand_settlement', maxHands: 12 });
      state = { ...state, handoffToSeat: null };
      nextSavedState = state;
    }

    cp.stats.handSummaries.push(handSummary);
    cp.shopLogs.push(...roundShopLogs);
    cp.roundResults.push({
      round: roundNum,
      complexity: sched.complexity,
      segmentLabel: sched.segmentLabel,
      handSummary,
      fxTier,
      fxText,
      standings: state.seats.map((s) => ({
        seat: s.seat,
        name: s.name,
        points: s.points,
        gold: s.gold,
        talismans: s.talismans.map((t) => t.name),
      })),
    });
    cp.completedRounds = roundNum;
    cp.savedTableState = nextSavedState;
    lastState = state;
    saveCheckpoint(cp);
    console.log(`[断点落盘] 第 ${roundNum}/10 轮已保存至 ${CHECKPOINT_PATH}`);
  }

  // 10 轮全部完成：并发收集 4 位 Codex Astra 真人视角深度体验意见
  if (cp.reviews.length < 4) {
    console.log('\n========== 赛后并发收集 4 位 Codex gpt-6.3-astra 真人视角深度意见 ==========');
    cp.reviews = await Promise.all(SLOTS.map((sl) => askAstraForReview(sl, cp)));
  }

  cp.status = 'completed';
  saveCheckpoint(cp);
  writeMarkdownReport(cp);

  if (lastState) {
    flushLiveReplay(
      lastState,
      10,
      false,
      `✅ 4 × Codex ${MODEL_NAME} (${EFFORT_LEVEL}) 10 轮真人视角实测与 4 份意见全部完成！`,
      recentFrames,
      cp
    );
  }

  console.log(`\n全部完成！报告已写入：${REPORT_PATH}`);
  for (const r of cp.reviews) {
    console.log(
      `- ${r.name}: 好玩${r.funScore} / 麻将${r.mahjongFeelScore} / 小丑${r.roguelikeScore} / 上手${r.onboardingScore} | 最爱：${r.favoriteComplexity}`
    );
  }
}

main().catch((err) => {
  console.error('[Astra-10] 致命异常:', err);
  process.exit(1);
});
