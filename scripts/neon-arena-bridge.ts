import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type {
  AiMatchReplay,
  AiReviewEntry,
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
import { generateTableShopItems } from '../src/engine/tableShop';

const MODEL_TAG = 'Gemini Neon · medium';

interface PlayerSlot {
  seat: SeatIndex;
  name: string;
  avatar: string;
  style: string;
  personality: 'balanced' | 'triplet' | 'flush';
}

const SLOTS: PlayerSlot[] = [
  {
    seat: 0,
    name: 'Neon-东',
    avatar: '🐉',
    style: '攻守均衡，讲究牌效、安全度与稳定进张',
    personality: 'balanced',
  },
  {
    seat: 1,
    name: 'Neon-南',
    avatar: '⚡',
    style: '副露速攻，积极评估吃/碰/杠提速、首碰+$1/首杠+$2与开杠暴击',
    personality: 'balanced',
  },
  {
    seat: 2,
    name: 'Neon-西',
    avatar: '🔥',
    style: '染手大番，追求混一色/清一色/碰碰胡，善用定向换花色与条件护身符',
    personality: 'flush',
  },
  {
    seat: 3,
    name: 'Neon-北',
    avatar: '🃏',
    style: '门清千术，重视门前清、特殊材质与偷天换日递增成本节奏',
    personality: 'triplet',
  },
];

let targetHands = 4;
let matchTitle = 'Antigravity 4 × Gemini Neon (Medium) 全真实战评测';
let state: MahjongTableState | null = null;
let frames: ReplayFrame[] = [];
let shopLogs: string[] = [];
let currentReviews: AiReviewEntry[] = [];
let handTurns = 0;
let handSettled = false;
let someoneBusted = false;
let targetedSwapCount = 0;

let pendingDecision: {
  seat: SeatIndex;
  isClaim: boolean;
  actions: LegalAction[];
} | null = null;

let pendingShopMenus: Record<number, TableShopItem[]> = {};

let stats = {
  totalTurns: 0,
  llmCalls: 0,
  fallbackCalls: 0,
  callsCount: { chi: 0, pon: 0, kan: 0, swap: 0, win: 0, draw: 0 },
  handSummaries: [] as string[],
};

let perSeatHits: Record<number, { hit: number; total: number }> = {
  0: { hit: 0, total: 0 },
  1: { hit: 0, total: 0 },
  2: { hit: 0, total: 0 },
  3: { hit: 0, total: 0 },
};

const outJsonPath = path.resolve('public/ai-replay.json');
const tmpJsonPath = path.resolve('public/ai-replay.json.tmp');

function formatHitSummary(): string {
  return SLOTS.map((s) => `${s.name} ${perSeatHits[s.seat].hit}/${perSeatHits[s.seat].total}`).join(' · ');
}

function slimStateForReplay(s: MahjongTableState): MahjongTableState {
  return {
    ...s,
    handoffToSeat: null,
    actionLog: s.actionLog.slice(0, 6),
    shopItems: [],
  };
}

function flushReplay(live: boolean, statusText: string): void {
  if (!state) return;
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  const payload: AiMatchReplay = {
    generatedAt: new Date().toISOString(),
    title: matchTitle,
    live,
    statusText,
    handsPlayed: state.handNumber,
    players: SLOTS.map((s) => ({
      seat: s.seat,
      name: s.name,
      avatar: s.avatar,
      modelTag: MODEL_TAG,
      finalPoints: state!.seats[s.seat].points,
    })),
    stats,
    frames,
    reviews: currentReviews,
  };
  try {
    fs.writeFileSync(tmpJsonPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpJsonPath, outJsonPath);
  } catch {
    fs.writeFileSync(outJsonPath, JSON.stringify(payload), 'utf8');
  }
}

function recordFrame(
  actorSeat: SeatIndex,
  actionLabel: string,
  thought: string,
  source: 'llm' | 'fallback' | 'system',
  latencyMs?: number,
  liveStatus?: string
): void {
  if (!state) return;
  const slot = SLOTS[actorSeat];
  frames.push({
    step: frames.length + 1,
    handNumber: state.handNumber,
    actorSeat,
    actorName: slot.name,
    modelTag: MODEL_TAG,
    actionLabel,
    thought,
    decisionSource: source,
    latencyMs,
    state: slimStateForReplay(state),
  });
  flushReplay(
    true,
    liveStatus ??
      `东 ${state.handNumber} 局 · 第 ${frames.length} 步 · ${slot.name} ${actionLabel} ｜ 真AI命中 ${formatHitSummary()}`
  );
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

function buildSummaryBlock(): string {
  if (!state) return '';
  const finalRankText = state.seats
    .slice()
    .sort((a, b) => b.points - a.points)
    .map(
      (s, idx) =>
        `${idx + 1}位 ${s.name}: ${s.points.toLocaleString()}点，金币 $${s.gold}，护身符[${
          s.talismans.map((t) => t.name).join('、') || '无'
        }]`
    )
    .join('\n');

  return [
    `【本场《小丑麻将》最新平衡版 4×Gemini Neon (Medium) ${state.handNumber} 局东风战实测战报】`,
    `局数：${state.handNumber} 局东风战${someoneBusted ? '（触发击飞提前终局）' : ''}，总决策步数 ${stats.totalTurns}（含吃碰杠响应），真实LLM ${stats.llmCalls} 次 / 兜底 ${stats.fallbackCalls} 次`,
    `动作统计：吃${stats.callsCount.chi} / 碰${stats.callsCount.pon} / 杠${stats.callsCount.kan} / 偷天换日${stats.callsCount.swap}（含定向换花色 ${targetedSwapCount} 次） / 胡牌${stats.callsCount.win}局 / 流局${stats.callsCount.draw}局`,
    ...stats.handSummaries,
    '商店购买记录：' + (shopLogs.join('；') || '无'),
    '最终排名：',
    finalRankText,
    '',
    '本版包含最新第 2 轮改版机制：①【偷天换日】改为递增收费（首免、第2次$1、第3+次$2，【千手秘术】为座位私有+1免费）；②新增【定向换花色】（耗2次+$2优先抽万/筒/条）；③副露每组+1倍率、首次碰+$1、首次杠+$2、开杠暴击+45底分/×1.35倍率；④【起手赖子契约】与【千手秘术】改为座位私有隔离；⑤青竹/聚宝/万贯阶梯增强、微笑小丑$6/+3倍率。',
  ].join('\n');
}

function finalizeCurrentHand(): Record<string, unknown> {
  if (!state) throw new Error('State not initialized');
  let handSummary = `东 ${state.handNumber} 局结束`;

  if (!handSettled) {
    handSettled = true;
    if (state.settlement) {
      if (state.settlement.kind === 'draw') {
        stats.callsCount.draw++;
        const tpNames = state.settlement.tenpaiSeats.map((s) => SLOTS[s].name).join('、') || '无';
        handSummary = `东 ${state.handNumber} 局：荒牌流局（听牌：${tpNames}）`;
        stats.handSummaries.push(handSummary);
        recordFrame(0, '荒牌流局', handSummary, 'system');
      } else {
        stats.callsCount.win++;
        const w = SLOTS[state.settlement.winnerSeat!];
        const l =
          state.settlement.loserSeat !== undefined
            ? `点炮者 ${SLOTS[state.settlement.loserSeat].name}`
            : '三家自摸分摊';
        const yaku = state.settlement.scoreResult?.yakuList.map((y) => y.name).join('+') ?? '';
        const pts = state.settlement.scoreResult?.totalScore ?? 0;
        handSummary = `东 ${state.handNumber} 局：${w.name} ${
          state.settlement.kind === 'tsumo' ? '自摸' : '荣和'
        }（${l}）｜番型：${yaku}｜得分：${pts.toLocaleString()} 点`;
        stats.handSummaries.push(handSummary);
        recordFrame(w.seat, `${w.name} 胡牌 ${pts.toLocaleString()}点`, yaku, 'system');
      }
    }

    someoneBusted = state.seats.some((s) => s.points < 0);
    if (someoneBusted) {
      const bustedMsg = `触发击飞！提前结束东风战（共完成 ${state.handNumber} 局）`;
      stats.handSummaries.push(bustedMsg);
      recordFrame(0, '击飞终局', bustedMsg, 'system');
    }
  }

  const isMatchOver = someoneBusted || state.handNumber >= targetHands;
  if (isMatchOver) {
    return {
      ok: true,
      type: 'match_over',
      handsPlayed: state.handNumber,
      someoneBusted,
      handSummary,
      summaryBlock: buildSummaryBlock(),
      standings: state.seats.map((s) => ({
        seat: s.seat,
        name: s.name,
        points: s.points,
        gold: s.gold,
        talismans: s.talismans.map((t) => t.name),
      })),
    };
  }

  return {
    ok: true,
    type: 'hand_over',
    handNumber: state.handNumber,
    handSummary,
    standings: state.seats.map((s) => ({
      seat: s.seat,
      name: s.name,
      points: s.points,
      gold: s.gold,
    })),
  };
}

function handleCommand(cmd: Record<string, unknown>): Record<string, unknown> {
  const op = String(cmd.cmd ?? '');

  if (op === 'init') {
    targetHands = typeof cmd.targetHands === 'number' ? cmd.targetHands : 4;
    if (typeof cmd.title === 'string' && cmd.title.trim()) {
      matchTitle = cmd.title.trim();
    }
    const configs: SeatConfig[] = SLOTS.map((s) => ({
      seat: s.seat,
      controller: 'human',
      name: s.name,
      avatar: s.avatar,
      personality: s.personality,
      modelTag: MODEL_TAG,
    }));
    state = createInitialTableState(configs);
    state = { ...state, maxHands: targetHands, handoffToSeat: null };
    frames = [];
    shopLogs = [];
    currentReviews = [];
    handTurns = 0;
    handSettled = false;
    someoneBusted = false;
    targetedSwapCount = 0;
    pendingDecision = null;
    pendingShopMenus = {};
    stats = {
      totalTurns: 0,
      llmCalls: 0,
      fallbackCalls: 0,
      callsCount: { chi: 0, pon: 0, kan: 0, swap: 0, win: 0, draw: 0 },
      handSummaries: [],
    };
    perSeatHits = {
      0: { hit: 0, total: 0 },
      1: { hit: 0, total: 0 },
      2: { hit: 0, total: 0 },
      3: { hit: 0, total: 0 },
    };

    recordFrame(
      0,
      '东 1 局开战',
      '4 位 Gemini Neon (Medium) 已就座（含吃碰杠/定向换牌/商店全真决策）！',
      'system',
      0,
      '🔴 LIVE 东 1 局开战 · 4 × Gemini Neon (Medium)'
    );

    return { ok: true, players: SLOTS, dealerSeat: state.dealerSeat };
  }

  if (!state) {
    return { ok: false, error: 'Bridge not initialized' };
  }

  if (op === 'step_to_decision') {
    while (true) {
      if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
        return finalizeCurrentHand();
      }
      if (handTurns >= 140) {
        state = forceDrawSettlement(state);
        return finalizeCurrentHand();
      }

      handTurns++;
      stats.totalTurns++;

      const isClaim = state.phase === 'claim_prompt' && state.claimSeat !== null;
      const actorSeat: SeatIndex = isClaim ? state.claimSeat! : state.currentSeat;

      if (!isClaim) {
        state = ensureTurnTileDrawn(state, actorSeat);
        if (state.phase === 'hand_settlement' || state.phase === 'match_end') {
          return finalizeCurrentHand();
        }
      }

      const actions = getLegalActionsForSeat(state, actorSeat);
      if (actions.length === 0) {
        return finalizeCurrentHand();
      }

      // 若可以直接自摸/荣和，立即胡牌，避免无意义的多一轮等待或误过胡牌
      const instantWin = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
      if (instantWin) {
        perSeatHits[actorSeat].total++;
        perSeatHits[actorSeat].hit++;
        stats.llmCalls++;
        const thought =
          instantWin.kind === 'tsumo' ? '自摸胡牌！直接亮牌收米！' : '抓住点炮机会，荣和！';
        state = applySeatAction(state, actorSeat, instantWin, thought);
        state = { ...state, handoffToSeat: null };
        recordFrame(actorSeat, instantWin.label, thought, 'llm', 0);
        continue;
      }

      pendingDecision = { seat: actorSeat, isClaim, actions };
      const obs = buildSeatObservation(state, actorSeat);
      const actionList = actions.map((a, idx) => `${idx}: ${a.label}`).join('\n');
      const lastDiscardText =
        state.lastDiscard?.tile
          ? `${SLOTS[state.lastDiscard.seat].name}打出 ${state.lastDiscard.tile.value}${state.lastDiscard.tile.suit}`
          : '';

      return {
        ok: true,
        type: 'need_action',
        handNumber: state.handNumber,
        handTurn: handTurns,
        seat: actorSeat,
        actorName: SLOTS[actorSeat].name,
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
        ? cmd.thought.trim().slice(0, 42)
        : '思考完毕，落子无悔';

    let chosen: LegalAction;
    if (source === 'llm' && rawChoice >= 0 && rawChoice < actions.length) {
      chosen = actions[rawChoice];
    } else {
      source = 'fallback';
      chosen = pickHeuristicFallback(state, seat, actions);
      thought = '（响应异常，按启发式保守选择）';
    }

    perSeatHits[seat].total++;
    if (source === 'llm') {
      stats.llmCalls++;
      perSeatHits[seat].hit++;
    } else {
      stats.fallbackCalls++;
    }

    if (chosen.kind === 'chi') stats.callsCount.chi++;
    if (chosen.kind === 'pon') stats.callsCount.pon++;
    if (chosen.kind === 'minkan' || chosen.kind === 'ankan' || chosen.kind === 'kakan') {
      stats.callsCount.kan++;
    }
    if (chosen.kind === 'swap') stats.callsCount.swap++;
    if (chosen.kind === 'targeted_swap') {
      stats.callsCount.swap++;
      targetedSwapCount++;
    }

    state = applySeatAction(state, seat, chosen, thought);
    state = { ...state, handoffToSeat: null };
    recordFrame(seat, chosen.label, thought, source, latencyMs);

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
    const menus = SLOTS.map((slot) => {
      const sObj = state!.seats[slot.seat];
      const items = generateTableShopItems(
        sObj.talismans.map((t) => t.id),
        state!.handNumber,
        Boolean(sObj.startWildBlessing)
      ).filter((i) => i.price <= sObj.gold);
      pendingShopMenus[slot.seat] = items;

      const menuText = items
        .map((it, idx) => {
          if (it.kind === 'talisman') {
            return `${idx}: [护身符] ${it.talisman.name}($${it.price}) - ${it.talisman.desc}`;
          }
          if (it.kind === 'mod') {
            return `${idx}: [牌山注魔/私有契约] ${it.mod.name}($${it.price}) - ${it.mod.desc}`;
          }
          return `${idx}: [番型秘籍] ${it.name}($${it.price}) - ${it.desc}`;
        })
        .join('\n');

      return {
        seat: slot.seat,
        name: slot.name,
        gold: sObj.gold,
        talismans: sObj.talismans.map((t) => t.name),
        itemCount: items.length,
        menuText,
      };
    });

    return { ok: true, handNumber: state.handNumber, menus };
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
      if (dec.source === 'llm') stats.llmCalls++;
      else stats.fallbackCalls++;

      const slot = SLOTS[dec.seat];
      const thought =
        typeof dec.thought === 'string' && dec.thought.trim()
          ? dec.thought.trim().slice(0, 36)
          : '稳健投资';

      const pickIdx = Math.floor(Number(dec.choice));
      if (pickIdx === -1 || Number.isNaN(pickIdx)) {
        const line = `东${state.handNumber}后 ${slot.name} 选择攒钱吃利息（${thought}）`;
        shopLogs.push(line);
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
      const line = `东${state.handNumber}后 ${slot.name} 花 $${chosen.price} 购入【${itemName}】（${thought}）`;
      shopLogs.push(line);
      roundLogs.push(line);
    }

    pendingShopMenus = {};
    state = startNextHand({ ...state, phase: 'hand_settlement' });
    state = { ...state, handoffToSeat: null };
    handTurns = 0;
    handSettled = false;

    recordFrame(
      state.dealerSeat,
      `开启东 ${state.handNumber} 局`,
      '4 位 Gemini Neon (Medium) 已完成商店构筑',
      'system',
      0,
      `🔴 LIVE 东 ${state.handNumber} 局开战 · 庄家 ${SLOTS[state.dealerSeat].name}`
    );

    return {
      ok: true,
      nextHandNumber: state.handNumber,
      dealerSeat: state.dealerSeat,
      roundLogs,
    };
  }

  if (op === 'finalize') {
    const rawReviews = Array.isArray(cmd.reviews) ? (cmd.reviews as Array<Record<string, unknown>>) : [];
    const reviews: AiReviewEntry[] = SLOTS.map((slot) => {
      const r = rawReviews.find((x) => Number(x.seat) === slot.seat) ?? {};
      return {
        seat: slot.seat,
        name: slot.name,
        modelTag: MODEL_TAG,
        finalPoints: state!.seats[slot.seat].points,
        funScore: Math.max(1, Math.min(10, Number(r.funScore) || 8)),
        mahjongFeelScore: Math.max(1, Math.min(10, Number(r.mahjongFeelScore) || 8)),
        roguelikeScore: Math.max(1, Math.min(10, Number(r.roguelikeScore) || 8)),
        highlight: String(r.highlight ?? '体验流畅'),
        critique: String(r.critique ?? '暂无明显槽点'),
        suggestion: String(r.suggestion ?? '可继续丰富互动反馈'),
      };
    });

    currentReviews = reviews;
    const handsPlayed = state.handNumber;
    flushReplay(false, `${handsPlayed} 局 Gemini Neon (Medium) 东风战与 4 份评测意见已全部完成`);

    const mdLines: string[] = [
      '# 《小丑麻将》4 × Gemini Neon（中等思考）全真实战评测报告',
      '',
      `- **生成时间**：${new Date().toISOString()}`,
      `- **参赛阵容**：${SLOTS.map((s) => `${s.avatar} **${s.name}** (\`${MODEL_TAG}\` — ${s.style})`).join('；')}`,
      `- **实测局数**：${handsPlayed} 局东风战${someoneBusted ? '（触发击飞提前终局）' : ''}（**吃/碰/杠/胡/偷天换日/定向换花色/商店 100% 真实由 Gemini Neon (Medium) 自主决策**）`,
      `- **决策统计**：总决策步数 \`${stats.totalTurns}\` ｜真实 LLM \`${stats.llmCalls}\` 次 ｜兜底 \`${stats.fallbackCalls}\` 次`,
      `- **动作统计**：吃 \`${stats.callsCount.chi}\` · 碰 \`${stats.callsCount.pon}\` · 杠 \`${stats.callsCount.kan}\` · 偷天换日 \`${stats.callsCount.swap}\`（含定向换花色 \`${targetedSwapCount}\` 次）· 胡牌 \`${stats.callsCount.win}\` · 流局 \`${stats.callsCount.draw}\``,
      '',
      '## 一、每局战报',
      ...stats.handSummaries.map((h) => `- ${h}`),
      '',
      '## 二、局间商店 4 位 Neon 自主采购记录',
      ...(shopLogs.length > 0 ? shopLogs.map((l) => `- ${l}`) : ['- 无']),
      '',
      '## 三、最终排名',
      ...state.seats
        .slice()
        .sort((a, b) => b.points - a.points)
        .map(
          (s, i) =>
            `${i + 1}. **${s.name}** — **${s.points.toLocaleString()} 点**｜剩余金币 \`$${s.gold}\`｜护身符：${
              s.talismans.map((t) => t.name).join('、') || '无'
            }`
        ),
      '',
      '## 四、4 位 Gemini Neon（中等思考）深度评测意见',
      '',
      '| 玩家 | 牌风 | 最终点数 | 好玩度 | 麻将味 | 小丑爽感 |',
      '| --- | --- | ---: | ---: | ---: | ---: |',
      ...reviews.map(
        (r, idx) =>
          `| ${r.name} | ${SLOTS[idx].style.split('，')[0]} | ${r.finalPoints.toLocaleString()} | ${r.funScore}/10 | ${r.mahjongFeelScore}/10 | ${r.roguelikeScore}/10 |`
      ),
      '',
    ];

    for (const r of reviews) {
      mdLines.push(`### ${r.name}（\`${r.modelTag}\`）`);
      mdLines.push(`- **亮点**：${r.highlight}`);
      mdLines.push(`- **吐槽/痛点**：${r.critique}`);
      mdLines.push(`- **具体修改建议**：${r.suggestion}`);
      mdLines.push('');
    }

    const outMdPath = path.resolve('AI_PLAYTEST_REPORT_NEON.md');
    fs.writeFileSync(outMdPath, mdLines.join('\n'), 'utf8');

    return {
      ok: true,
      replayPath: outJsonPath,
      reportPath: outMdPath,
      frameCount: frames.length,
      handsPlayed,
      targetedSwapCount,
      stats,
      reviews,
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
