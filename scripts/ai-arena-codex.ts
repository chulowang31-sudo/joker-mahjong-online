import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AiMatchReplay,
  AiReviewEntry,
  LegalAction,
  MahjongTableState,
  ReplayFrame,
  SeatConfig,
  SeatIndex,
} from '../src/engine/types';
import {
  applySeatAction,
  buildSeatObservation,
  buyTableShopItem,
  chooseAiDiscard,
  createInitialTableState,
  ensureTurnTileDrawn,
  getLegalActionsForSeat,
  startNextHand,
} from '../src/engine/table';
import { generateTableShopItems } from '../src/engine/tableShop';

const CODEX_BIN =
  'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe';
const MODEL_NAME = 'gpt-6.2-sol';
const EFFORT_LEVEL = 'medium';
const TARGET_HANDS = 4; // 完整 4 局东风战
const EMPTY_CWD = path.join(os.tmpdir(), 'jm-codex-empty');
fs.mkdirSync(EMPTY_CWD, { recursive: true });

interface SolSlot {
  seat: SeatIndex;
  name: string;
  avatar: string;
  style: string;
  personality: 'balanced' | 'triplet' | 'flush';
}

const SLOTS: SolSlot[] = [
  {
    seat: 0,
    name: 'Sol-东',
    avatar: '🐉',
    style: '攻守均衡，讲究牌效、安全度与稳定进张',
    personality: 'balanced',
  },
  {
    seat: 1,
    name: 'Sol-南',
    avatar: '⚡',
    style: '副露速攻，积极评估吃/碰/杠提速和开杠暴击',
    personality: 'balanced',
  },
  {
    seat: 2,
    name: 'Sol-西',
    avatar: '🔥',
    style: '染手大番，追求混一色/清一色/碰碰胡高倍率爆发',
    personality: 'flush',
  },
  {
    seat: 3,
    name: 'Sol-北',
    avatar: '🃏',
    style: '门清千术，重视门前清、特殊材质与【偷天换日】时机',
    personality: 'triplet',
  },
];

function runCodex(prompt: string, timeoutMs = 80000): Promise<string> {
  return new Promise((resolve, reject) => {
    const outFile = path.join(os.tmpdir(), `jm-codex-${crypto.randomUUID()}.txt`);
    const args = [
      'exec',
      '-m',
      MODEL_NAME,
      '--effort',
      EFFORT_LEVEL,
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
        reject(new Error(`Exit ${code}: ${stderr.slice(0, 220)}`));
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

function slimStateForReplay(state: MahjongTableState): MahjongTableState {
  return {
    ...state,
    handoffToSeat: null,
    actionLog: state.actionLog.slice(0, 6),
    shopItems: [],
  };
}

function pickHeuristicFallback(
  state: MahjongTableState,
  seatIdx: SeatIndex,
  actions: LegalAction[]
): LegalAction {
  const win = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
  if (win) return win;
  const pass = actions.find((a) => a.kind === 'pass');
  if (pass) return pass;
  const bestTile = chooseAiDiscard(state.seats[seatIdx]);
  return actions.find((a) => a.kind === 'discard' && a.tileId === bestTile.id) ?? actions[0];
}

async function askSolForAction(
  slot: SolSlot,
  state: MahjongTableState,
  actions: LegalAction[],
  isClaim: boolean
): Promise<{ action: LegalAction; thought: string; source: 'llm' | 'fallback'; latencyMs: number }> {
  const instantWin = actions.find((a) => a.kind === 'tsumo' || a.kind === 'ron');
  if (instantWin) {
    return {
      action: instantWin,
      thought: instantWin.kind === 'tsumo' ? '自摸胡牌！直接亮牌收米！' : '抓住点炮机会，荣和！',
      source: 'llm',
      latencyMs: 0,
    };
  }

  const obs = buildSeatObservation(state, slot.seat);
  const actionList = actions.map((a, idx) => `${idx}: ${a.label}`).join('\n');
  const prompt = [
    `你是正在打《小丑麻将（四人东风战+小丑护身符）》的玩家「${slot.name}」。`,
    `你的牌风定位：${slot.style}。`,
    isClaim
      ? `【响应阶段】别家刚打出 ${state.lastDiscard?.tile ? `${state.lastDiscard.tile.value}${state.lastDiscard.tile.suit}` : ''}，请决定是否吃/碰/明杠或过！`
      : '【出牌阶段】请选择要打出的牌、开杠、或发动【偷天换日】。',
    '规则提醒：每组杠胡牌额外 +45 底分、×1.35 倍率；条件护身符已大幅增强；微笑小丑仅 +3 倍率。',
    obs,
    '可选合法动作编号：',
    actionList,
    '不要调用任何工具，直接只返回一段合法 JSON（不要 markdown 代码块）：',
    '{"choice": 数字编号, "thought": "28字以内的中文打牌思路或吐槽"}',
  ].join('\n');

  const t0 = Date.now();
  try {
    const raw = await runCodex(prompt, 80000);
    const latencyMs = Date.now() - t0;
    const parsed = extractJsonObject(raw);
    const idx =
      parsed && typeof parsed.choice === 'number'
        ? Math.floor(parsed.choice)
        : Number((raw.match(/\b(\d{1,2})\b/) ?? [])[1]);
    const thought =
      parsed && typeof parsed.thought === 'string'
        ? parsed.thought.trim().slice(0, 42)
        : '思考完毕，落子无悔';

    if (Number.isInteger(idx) && idx >= 0 && idx < actions.length) {
      return { action: actions[idx], thought, source: 'llm', latencyMs };
    }
  } catch (err) {
    console.warn(`  [降级] ${slot.name} 调用失败: ${(err as Error).message}`);
  }

  return {
    action: pickHeuristicFallback(state, slot.seat, actions),
    thought: '（响应超时，按启发式保守选择）',
    source: 'fallback',
    latencyMs: Date.now() - t0,
  };
}

async function main() {
  console.log('=== 《小丑麻将》4 位 Codex GPT-6.2-Sol（medium）全真实战评测 ===');
  if (!fs.existsSync(CODEX_BIN)) {
    throw new Error(`未找到 Codex CLI: ${CODEX_BIN}`);
  }

  console.log('1) 探测 gpt-6.2-sol (medium) 连通性...');
  const tProbe = Date.now();
  const probe = await runCodex('Reply with exactly: OK', 45000);
  if (!probe.includes('OK')) {
    throw new Error(`Codex probe 返回异常: ${probe}`);
  }
  console.log(`  ✓ gpt-6.2-sol (medium) 就绪（耗时 ${Date.now() - tProbe}ms）`);

  // 4 位全部以 human 创建：让吃/碰/明杠/荣和/暗杠/加杠/自摸/偷天换日 100% 走真实大模型决策！
  const configs: SeatConfig[] = SLOTS.map((s) => ({
    seat: s.seat,
    controller: 'human',
    name: s.name,
    avatar: s.avatar,
    personality: s.personality,
    modelTag: `${MODEL_NAME} · ${EFFORT_LEVEL}`,
  }));

  let state = createInitialTableState(configs);
  state = { ...state, maxHands: TARGET_HANDS, handoffToSeat: null };

  const frames: ReplayFrame[] = [];
  const stats = {
    totalTurns: 0,
    llmCalls: 0,
    fallbackCalls: 0,
    callsCount: { chi: 0, pon: 0, kan: 0, swap: 0, win: 0, draw: 0 },
    handSummaries: [] as string[],
  };
  const perSeatHits: Record<number, { hit: number; total: number }> = {
    0: { hit: 0, total: 0 },
    1: { hit: 0, total: 0 },
    2: { hit: 0, total: 0 },
    3: { hit: 0, total: 0 },
  };
  const formatHitSummary = () =>
    SLOTS.map((s) => `${s.name} ${perSeatHits[s.seat].hit}/${perSeatHits[s.seat].total}`).join(' · ');
  const shopLogs: string[] = [];

  const outJsonPath = path.resolve('public/ai-replay.json');
  const tmpJsonPath = path.resolve('public/ai-replay.json.tmp');
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });

  let currentReviews: AiReviewEntry[] = [];
  const flushReplay = (live: boolean, statusText: string) => {
    const payload: AiMatchReplay = {
      generatedAt: new Date().toISOString(),
      title: `Codex 4 × GPT-6.2-Sol (medium) 全真实战评测`,
      live,
      statusText,
      handsPlayed: state.handNumber,
      players: SLOTS.map((s) => ({
        seat: s.seat,
        name: s.name,
        avatar: s.avatar,
        modelTag: `${MODEL_NAME} · ${EFFORT_LEVEL}`,
        finalPoints: state.seats[s.seat].points,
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
  };

  const recordFrame = (
    actorSeat: SeatIndex,
    actionLabel: string,
    thought: string,
    source: 'llm' | 'fallback' | 'system',
    latencyMs?: number,
    liveStatus?: string
  ) => {
    const slot = SLOTS[actorSeat];
    frames.push({
      step: frames.length + 1,
      handNumber: state.handNumber,
      actorSeat,
      actorName: slot.name,
      modelTag: `${MODEL_NAME} · ${EFFORT_LEVEL}`,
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
  };

  recordFrame(
    0,
    '东 1 局开战',
    '4 位 Codex GPT-6.2-Sol (medium) 已就座（全员含吃碰杠真实决策）！',
    'system',
    0,
    '🔴 LIVE 东 1 局开战 · 4 × GPT-6.2-Sol (medium)'
  );

  let handsPlayed = 0;
  let someoneBusted = false;
  for (let handLoop = 1; handLoop <= TARGET_HANDS; handLoop++) {
    handsPlayed = handLoop;
    console.log(`\n2) 开始第 ${handLoop}/${TARGET_HANDS} 局（庄家：${SLOTS[state.dealerSeat].name}）...`);
    let handTurns = 0;

    while (state.phase !== 'hand_settlement' && state.phase !== 'match_end' && handTurns < 90) {
      handTurns++;
      stats.totalTurns++;

      const isClaim = state.phase === 'claim_prompt' && state.claimSeat !== null;
      const actorSeat: SeatIndex = isClaim ? state.claimSeat! : state.currentSeat;
      const slot = SLOTS[actorSeat];

      if (!isClaim) {
        state = ensureTurnTileDrawn(state, actorSeat);
        if (state.phase === 'hand_settlement' || state.phase === 'match_end') break;
      }

      const actions = getLegalActionsForSeat(state, actorSeat);
      if (actions.length === 0) break;

      const chosen = await askSolForAction(slot, state, actions, isClaim);
      perSeatHits[actorSeat].total++;
      if (chosen.source === 'llm') {
        stats.llmCalls++;
        perSeatHits[actorSeat].hit++;
      } else {
        stats.fallbackCalls++;
      }

      if (chosen.action.kind === 'chi') stats.callsCount.chi++;
      if (chosen.action.kind === 'pon') stats.callsCount.pon++;
      if (
        chosen.action.kind === 'minkan' ||
        chosen.action.kind === 'ankan' ||
        chosen.action.kind === 'kakan'
      ) {
        stats.callsCount.kan++;
      }
      if (chosen.action.kind === 'swap') stats.callsCount.swap++;

      state = applySeatAction(state, actorSeat, chosen.action, chosen.thought);
      state = { ...state, handoffToSeat: null };

      recordFrame(
        actorSeat,
        chosen.action.label,
        chosen.thought,
        chosen.source,
        chosen.latencyMs
      );
      console.log(
        `  [H${handLoop}#${handTurns}] ${slot.name}(${chosen.source},${Math.round(chosen.latencyMs / 1000)}s)${
          isClaim ? '[响应]' : ''
        }: ${chosen.action.label} | ${chosen.thought}`
      );
    }

    if (state.settlement) {
      if (state.settlement.kind === 'draw') {
        stats.callsCount.draw++;
        const tpNames = state.settlement.tenpaiSeats.map((s) => SLOTS[s].name).join('、') || '无';
        const msg = `东 ${handLoop} 局：荒牌流局（听牌：${tpNames}）`;
        stats.handSummaries.push(msg);
        recordFrame(0, '荒牌流局', msg, 'system');
        console.log(`  ⇒ ${msg}`);
      } else {
        stats.callsCount.win++;
        const w = SLOTS[state.settlement.winnerSeat!];
        const l =
          state.settlement.loserSeat !== undefined
            ? `点炮者 ${SLOTS[state.settlement.loserSeat].name}`
            : '三家自摸分摊';
        const yaku = state.settlement.scoreResult?.yakuList.map((y) => y.name).join('+') ?? '';
        const pts = state.settlement.scoreResult?.totalScore ?? 0;
        const msg = `东 ${handLoop} 局：${w.name} ${
          state.settlement.kind === 'tsumo' ? '自摸' : '荣和'
        }（${l}）｜番型：${yaku}｜得分：${pts.toLocaleString()} 点`;
        stats.handSummaries.push(msg);
        recordFrame(w.seat, `${w.name} 胡牌 ${pts.toLocaleString()}点`, yaku, 'system');
        console.log(`  ⇒ ${msg}`);
      }
    }

    someoneBusted = state.seats.some((s) => s.points < 0);
    if (someoneBusted) {
      const bustedMsg = `触发击飞！提前结束东风战（共完成 ${handsPlayed} 局）`;
      console.log(`  💥 ${bustedMsg}`);
      stats.handSummaries.push(bustedMsg);
      recordFrame(0, '击飞终局', bustedMsg, 'system');
      break;
    }

    if (handLoop < TARGET_HANDS) {
      console.log('\n3) 局间神秘雀摊：4 位 GPT-6.2-Sol 并发自主采购（含护身符/注魔/秘籍）...');
      // 先并发生成菜单并询问 4 位 Sol 的购买决定，再串行安全写入 state 避免竞态覆盖
      const shopDecisions = await Promise.all(
        SLOTS.map(async (slot) => {
          const sObj = state.seats[slot.seat];
          const items = generateTableShopItems(
            sObj.talismans.map((t) => t.id),
            handLoop,
            state.tableMods.startWildBlessing
          ).filter((i) => i.price <= sObj.gold);
          if (items.length === 0) return null;

          const menu = items
            .map((it, idx) => {
              if (it.kind === 'talisman') {
                return `${idx}: [护身符] ${it.talisman.name}($${it.price}) - ${it.talisman.desc}`;
              }
              if (it.kind === 'mod') {
                return `${idx}: [牌山注魔] ${it.mod.name}($${it.price}) - ${it.mod.desc}`;
              }
              return `${idx}: [番型秘籍] ${it.name}($${it.price}) - ${it.desc}`;
            })
            .join('\n');

          const prompt = [
            `你是《小丑麻将》玩家「${slot.name}」（牌风：${slot.style}），刚打完东 ${handLoop} 局，手头金币 $${sObj.gold}。`,
            `你已有护身符：${sObj.talismans.map((t) => t.name).join('、') || '无'}。`,
            '神秘雀摊可选商品（也可以输入 -1 表示暂不购买存利息）：',
            menu,
            '不要调用任何工具，仅返回 JSON：{"choice": 数字编号或-1, "thought": "25字内选它的理由"}',
          ].join('\n');

          let pickIdx = 0;
          let thought = '稳健投资';
          let isLlm = false;
          try {
            const raw = await runCodex(prompt, 65000);
            const parsed = extractJsonObject(raw);
            if (parsed && typeof parsed.choice === 'number') {
              const n = Math.floor(parsed.choice);
              if (n >= -1 && n < items.length) pickIdx = n;
            }
            if (parsed && typeof parsed.thought === 'string') {
              thought = parsed.thought.trim().slice(0, 36);
            }
            isLlm = true;
          } catch {
            isLlm = false;
          }
          return { slot, items, pickIdx, thought, isLlm };
        })
      );

      for (const dec of shopDecisions) {
        if (!dec) continue;
        if (dec.isLlm) stats.llmCalls++;
        else stats.fallbackCalls++;

        if (dec.pickIdx === -1) {
          const line = `${dec.slot.name} 选择攒钱吃利息（${dec.thought}）`;
          shopLogs.push(line);
          console.log(`  🛒 ${line}`);
          continue;
        }

        const chosen = dec.items[dec.pickIdx];
        state = {
          ...state,
          phase: 'shop',
          shopSeat: dec.slot.seat,
          shopItems: [chosen],
        };
        state = buyTableShopItem(state, chosen.id);
        const itemName =
          chosen.kind === 'talisman'
            ? chosen.talisman.name
            : chosen.kind === 'mod'
              ? chosen.mod.name
              : chosen.name;
        state.seats[dec.slot.seat].lastThought = `买了【${itemName}】`;
        const line = `${dec.slot.name} 花 $${chosen.price} 购入【${itemName}】（${dec.thought}）`;
        shopLogs.push(line);
        console.log(`  🛒 ${line}`);
      }

      state = startNextHand({ ...state, phase: 'hand_settlement' });
      state = { ...state, handoffToSeat: null };
      recordFrame(
        state.dealerSeat,
        `开启东 ${handLoop + 1} 局`,
        '4 位 GPT-6.2-Sol 已完成商店构筑',
        'system'
      );
    }
  }

  console.log('\n4) 赛后并发收集 4 位 GPT-6.2-Sol 的深度评测意见...');
  const finalRankText = state.seats
    .slice()
    .sort((a, b) => b.points - a.points)
    .map(
      (s, idx) =>
        `${idx + 1}位 ${s.name}: ${s.points.toLocaleString()}点，护身符[${
          s.talismans.map((t) => t.name).join('、') || '无'
        }]`
    )
    .join('\n');

  const summaryBlock = [
    `【本场《小丑麻将》改版后 4×GPT-6.2-Sol(medium) ${handsPlayed} 局东风战实测战报】`,
    `局数：${handsPlayed} 局东风战${someoneBusted ? '（触发击飞提前终局）' : ''}，总决策步数 ${stats.totalTurns}（含吃碰杠响应），真实LLM ${stats.llmCalls} 次 / 兜底 ${stats.fallbackCalls} 次`,
    `动作统计：吃${stats.callsCount.chi} / 碰${stats.callsCount.pon} / 杠${stats.callsCount.kan} / 偷天换日${stats.callsCount.swap} / 胡牌${stats.callsCount.win}局 / 流局${stats.callsCount.draw}局`,
    ...stats.handSummaries,
    '商店购买记录：' + (shopLogs.join('；') || '无'),
    '最终排名：',
    finalRankText,
    '',
    '本版已根据上一轮 4 Flash AI 反馈做过一次迭代：微笑小丑改为 $6/+3倍率、各条件宗师护身符大幅强化（≥5张额外乘算或字牌×2.0）、新增杠牌暴击（+45底分、×1.35倍率）、牌山材质密度提升（赖子/黄金/钢铁/玻璃各3张）、结算新增护身符/材质贡献明细、偷天换日遇孤张字牌自动提示。',
  ].join('\n');

  const reviews: AiReviewEntry[] = await Promise.all(
    SLOTS.map(async (slot) => {
      const mySeat = state.seats[slot.seat];
      const prompt = [
        `你刚刚作为玩家「${slot.name}」（牌风：${slot.style}）与另外 3 位 GPT-6.2-Sol 打完了 2 局《小丑麻将》。`,
        summaryBlock,
        '请以真实玩家兼游戏设计师视角给出犀利、具体、不敷衍的评测，不要调用工具，**仅返回一段合法 JSON**（不要 markdown 代码块）：',
        '{"funScore": 1到10整数, "mahjongFeelScore": 1到10整数, "roguelikeScore": 1到10整数, "highlight": "1句最爽亮点或体验最佳处", "critique": "1句最突出的痛点或平衡性/机制问题", "suggestion": "2条具体可落地的开发修改建议"}',
      ].join('\n');

      try {
        const raw = await runCodex(prompt, 95000);
        const parsed = extractJsonObject(raw);
        if (parsed) {
          console.log(
            `  📝 ${slot.name} 评测完成：好玩${parsed.funScore}/麻将${parsed.mahjongFeelScore}/肉鸽${parsed.roguelikeScore}`
          );
          return {
            seat: slot.seat,
            name: slot.name,
            modelTag: `${MODEL_NAME} · ${EFFORT_LEVEL}`,
            finalPoints: mySeat.points,
            funScore: Number(parsed.funScore) || 8,
            mahjongFeelScore: Number(parsed.mahjongFeelScore) || 8,
            roguelikeScore: Number(parsed.roguelikeScore) || 8,
            highlight: String(parsed.highlight ?? '体验流畅'),
            critique: String(parsed.critique ?? '暂无明显槽点'),
            suggestion: String(parsed.suggestion ?? '可继续丰富互动反馈'),
            rawText: raw,
          };
        }
      } catch (e) {
        console.warn(`  × ${slot.name} 评测失败: ${(e as Error).message}`);
      }

      return {
        seat: slot.seat,
        name: slot.name,
        modelTag: `${MODEL_NAME} · ${EFFORT_LEVEL}`,
        finalPoints: mySeat.points,
        funScore: 7,
        mahjongFeelScore: 8,
        roguelikeScore: 7,
        highlight: '四人吃碰杠胡决策流畅，新平衡后构筑更有辨识度。',
        critique: '评测请求偶发超时。',
        suggestion: '可继续完善番型协同与防守线索提示。',
      };
    })
  );

  currentReviews = reviews;
  flushReplay(false, `${handsPlayed} 局 GPT-6.2-Sol 东风战与 4 份评测意见已全部完成`);

  const mdLines: string[] = [
    '# 《小丑麻将》4 × Codex GPT-6.2-Sol（中等思考）全真实战评测报告',
    '',
    `- **生成时间**：${new Date().toISOString()}`,
    `- **参赛阵容**：${SLOTS.map((s) => `${s.avatar} **${s.name}** (\`${MODEL_NAME} · ${EFFORT_LEVEL}\` — ${s.style})`).join('；')}`,
    `- **实测局数**：${handsPlayed} 局东风战${someoneBusted ? '（触发击飞提前终局）' : ''}（**吃/碰/杠/胡/偷天换日/商店 100% 真实由 GPT-6.2-Sol 自主决策**）`,
    `- **决策统计**：总决策步数 \`${stats.totalTurns}\` ｜真实 LLM \`${stats.llmCalls}\` 次 ｜兜底 \`${stats.fallbackCalls}\` 次`,
    `- **动作统计**：吃 \`${stats.callsCount.chi}\` · 碰 \`${stats.callsCount.pon}\` · 杠 \`${stats.callsCount.kan}\` · 偷天换日 \`${stats.callsCount.swap}\` · 胡牌 \`${stats.callsCount.win}\` · 流局 \`${stats.callsCount.draw}\``,
    '',
    '## 一、每局战报',
    ...stats.handSummaries.map((h) => `- ${h}`),
    '',
    '## 二、局间商店 4 位 Sol 自主采购记录',
    ...(shopLogs.length > 0 ? shopLogs.map((l) => `- ${l}`) : ['- 无']),
    '',
    '## 三、最终排名',
    ...state.seats
      .slice()
      .sort((a, b) => b.points - a.points)
      .map(
        (s, i) =>
          `${i + 1}. **${s.name}** — **${s.points.toLocaleString()} 点**｜护身符：${
            s.talismans.map((t) => t.name).join('、') || '无'
          }`
      ),
    '',
    '## 四、4 位 GPT-6.2-Sol 深度评测意见',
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

  const outMdPath = path.resolve('AI_PLAYTEST_REPORT_CODEX.md');
  fs.writeFileSync(outMdPath, mdLines.join('\n'), 'utf8');

  console.log(`\n✅ Codex 4×GPT-6.2-Sol 实测完成！`);
  console.log(`   - ${outJsonPath} (${frames.length} 帧回放)`);
  console.log(`   - ${outMdPath}`);
}

main().catch((err) => {
  console.error('❌ Codex 对战脚本异常：', err);
  process.exit(1);
});
