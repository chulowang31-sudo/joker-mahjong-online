import type {
  GameComplexity,
  HandStructure,
  OpenMeld,
  ScoreResult,
  ScoreStep,
  Suit,
  TalismanDef,
  Tile,
  YakuDef,
  YakuId,
  YakuResultItem,
} from './types';
import { getComplexityPreset } from './complexity';
import { buildPartialStructure, evaluateAllWinStructures } from './handEval';
import { tileBaseChips, tileLabel } from './tiles';

export const YAKU_CATALOG: Record<YakuId, YakuDef> = {
  scatter_hand: {
    id: 'scatter_hand',
    name: '散牌架子',
    desc: '未胡牌保底',
    baseChips: 20,
    baseMult: 1,
    levelChips: 8,
    levelMult: 1,
  },
  pinghu: {
    id: 'pinghu',
    name: '平胡',
    desc: '4 面子 + 1 雀头完成标准胡牌',
    baseChips: 80,
    baseMult: 4,
    levelChips: 30,
    levelMult: 2,
  },
  menzen_tsumo: {
    id: 'menzen_tsumo',
    name: '门清自摸',
    desc: '无吃碰明杠状态下亲手自摸胡牌',
    baseChips: 75,
    baseMult: 4,
    levelChips: 25,
    levelMult: 2,
  },
  rinshan: {
    id: 'rinshan',
    name: '杠上开花',
    desc: '开杠补摸的岭上牌直接自摸胡牌',
    baseChips: 90,
    baseMult: 5,
    levelChips: 30,
    levelMult: 2,
  },
  haitei: {
    id: 'haitei',
    name: '海底捞月',
    desc: '牌山最后一张牌完成胡牌',
    baseChips: 80,
    baseMult: 4,
    levelChips: 30,
    levelMult: 2,
  },
  tanyao: {
    id: 'tanyao',
    name: '断幺九',
    desc: '全部非百搭牌均为 2~8 的数牌',
    baseChips: 65,
    baseMult: 3,
    levelChips: 25,
    levelMult: 2,
  },
  all_sequences: {
    id: 'all_sequences',
    name: '全顺子',
    desc: '4 组面子全部为顺子',
    baseChips: 75,
    baseMult: 3,
    levelChips: 25,
    levelMult: 2,
  },
  all_triplets: {
    id: 'all_triplets',
    name: '碰碰胡',
    desc: '4 组面子全部为刻子或杠',
    baseChips: 220,
    baseMult: 8,
    levelChips: 50,
    levelMult: 3,
  },
  seven_pairs: {
    id: 'seven_pairs',
    name: '七对子',
    desc: '门清状态下凑齐 7 组对子',
    baseChips: 180,
    baseMult: 7,
    levelChips: 45,
    levelMult: 3,
  },
  dragon_triplet: {
    id: 'dragon_triplet',
    name: '三元刻',
    desc: '每拥有 1 组红中/发财/白板刻子或杠计一次',
    baseChips: 65,
    baseMult: 3,
    levelChips: 25,
    levelMult: 2,
  },
  half_flush: {
    id: 'half_flush',
    name: '混一色',
    desc: '仅包含单一花色数牌与字牌',
    baseChips: 185,
    baseMult: 7,
    levelChips: 45,
    levelMult: 3,
  },
  pure_straight: {
    id: 'pure_straight',
    name: '一气通贯',
    desc: '同花色包含 123 + 456 + 789 三组顺子',
    baseChips: 190,
    baseMult: 7,
    levelChips: 45,
    levelMult: 3,
  },
  full_flush: {
    id: 'full_flush',
    name: '清一色',
    desc: '全部非百搭牌均为同一花色数牌',
    baseChips: 320,
    baseMult: 12,
    levelChips: 65,
    levelMult: 4,
  },
  big_three_dragons: {
    id: 'big_three_dragons',
    name: '大三元',
    desc: '同时凑齐红中、发财、白板三组刻子/杠',
    baseChips: 340,
    baseMult: 14,
    levelChips: 80,
    levelMult: 5,
  },
  all_honors: {
    id: 'all_honors',
    name: '字一色',
    desc: '全部非百搭牌均为字牌',
    baseChips: 380,
    baseMult: 16,
    levelChips: 90,
    levelMult: 5,
  },
};

export const UPGRADABLE_YAKU_IDS: YakuId[] = [
  'pinghu',
  'menzen_tsumo',
  'tanyao',
  'all_sequences',
  'all_triplets',
  'seven_pairs',
  'dragon_triplet',
  'half_flush',
  'pure_straight',
  'full_flush',
  'big_three_dragons',
  'all_honors',
];

export function createDefaultYakuLevels(): Record<YakuId, number> {
  return {
    scatter_hand: 1,
    pinghu: 1,
    menzen_tsumo: 1,
    rinshan: 1,
    haitei: 1,
    tanyao: 1,
    all_sequences: 1,
    all_triplets: 1,
    seven_pairs: 1,
    dragon_triplet: 1,
    half_flush: 1,
    pure_straight: 1,
    full_flush: 1,
    big_three_dragons: 1,
    all_honors: 1,
  };
}

export function getYakuStats(id: YakuId, level: number): { chips: number; mult: number } {
  const def = YAKU_CATALOG[id];
  const bonusLv = Math.max(0, level - 1);
  return {
    chips: def.baseChips + bonusLv * def.levelChips,
    mult: def.baseMult + bonusLv * def.levelMult,
  };
}

export interface MahjongScoreContext {
  isTsumo: boolean;
  isMenzen: boolean;
  isRinshan?: boolean;
  isHaitei?: boolean;
  gold: number;
  points: number;
  complexity?: GameComplexity;
  lostLastHand?: boolean;
  lossStreak?: number;
  dryRun?: boolean;
  rng?: () => number;
}

function roundMult(val: number): number {
  return Math.round(val * 100) / 100;
}

function detectYaku(
  allTiles: readonly Tile[],
  structure: HandStructure,
  yakuLevels: Record<YakuId, number>,
  ctx: MahjongScoreContext
): { yakuList: YakuResultItem[]; isFlush: boolean } {
  if (!structure.isWin) {
    const lv = yakuLevels.scatter_hand ?? 1;
    const stats = getYakuStats('scatter_hand', lv);
    return {
      yakuList: [
        {
          id: 'scatter_hand',
          name: '散牌架子',
          level: lv,
          chips: stats.chips,
          mult: stats.mult,
        },
      ],
      isFlush: false,
    };
  }

  const list: YakuResultItem[] = [];
  const pushYaku = (id: YakuId, count = 1) => {
    const lv = yakuLevels[id] ?? 1;
    const stats = getYakuStats(id, lv);
    for (let i = 0; i < count; i++) {
      list.push({
        id,
        name: YAKU_CATALOG[id].name,
        level: lv,
        chips: stats.chips,
        mult: stats.mult,
      });
    }
  };

  const nonWild = allTiles.filter((t) => t.material !== 'wild');
  const numSuits = new Set<Suit>(nonWild.filter((t) => t.suit !== 'z').map((t) => t.suit));
  const hasHonor = nonWild.some((t) => t.suit === 'z');
  const isAllTanyao = nonWild.every((t) => t.suit !== 'z' && t.value >= 2 && t.value <= 8);

  if (structure.winType === 'seven_pairs') {
    pushYaku('seven_pairs');
  } else {
    pushYaku('pinghu');

    const triplets = structure.melds.filter((m) => m.type === 'triplet');
    const sequences = structure.melds.filter((m) => m.type === 'sequence');

    if (sequences.length === 4) pushYaku('all_sequences');
    if (triplets.length === 4) pushYaku('all_triplets');

    const dragonKinds = triplets
      .map((m) => m.baseKind)
      .filter((k) => k === 31 || k === 32 || k === 33);
    const uniqueDragons = new Set(dragonKinds);
    if (uniqueDragons.size === 3) {
      pushYaku('big_three_dragons');
    } else if (dragonKinds.length > 0) {
      pushYaku('dragon_triplet', dragonKinds.length);
    }

    const seqBases = new Set(sequences.map((m) => m.baseKind));
    for (let s = 0; s < 3; s++) {
      const base = s * 9;
      if (seqBases.has(base) && seqBases.has(base + 3) && seqBases.has(base + 6)) {
        pushYaku('pure_straight');
        break;
      }
    }
  }

  if (ctx.isTsumo && ctx.isMenzen) pushYaku('menzen_tsumo');
  if (ctx.isRinshan) pushYaku('rinshan');
  if (ctx.isHaitei) pushYaku('haitei');
  if (isAllTanyao) pushYaku('tanyao');

  let isFlush = false;
  if (numSuits.size === 0 && hasHonor) {
    pushYaku('all_honors');
    isFlush = true;
  } else if (numSuits.size === 1 && !hasHonor) {
    pushYaku('full_flush');
    isFlush = true;
  } else if (numSuits.size === 1 && hasHonor) {
    pushYaku('half_flush');
    isFlush = true;
  }

  return { yakuList: list, isFlush };
}

function scoreSingle(
  allTiles: readonly Tile[],
  openMelds: readonly OpenMeld[],
  structure: HandStructure,
  talismans: readonly TalismanDef[],
  yakuLevels: Record<YakuId, number>,
  ctx: MahjongScoreContext
): ScoreResult {
  const rng = ctx.rng ?? Math.random;
  const steps: ScoreStep[] = [];
  let chips = 0;
  let mult = 0;
  let goldEarned = 0;
  const shatteredTileIds: string[] = [];
  let stepIdx = 1;

  const { yakuList, isFlush } = detectYaku(allTiles, structure, yakuLevels, ctx);

  // 1. 番型
  for (const y of yakuList) {
    chips += y.chips;
    mult += y.mult;
    steps.push({
      id: `s_${stepIdx++}`,
      sourceType: 'yaku',
      label: `${y.name} Lv.${y.level}`,
      detail: `+${y.chips} 底分 · +${y.mult} 倍率`,
      deltaChips: y.chips,
      deltaMult: y.mult,
      chipsAfter: chips,
      multAfter: roundMult(mult),
    });
  }

  const baseChips = chips;

  // 2. 全部手牌（含暗牌与副露）基础底分与材质触发
  for (const tile of allTiles) {
    const tc = Math.max(4, Math.round(tileBaseChips(tile) * 0.65));
    chips += tc;
    steps.push({
      id: `s_${stepIdx++}`,
      sourceType: 'tile',
      label: tileLabel(tile),
      detail: `+${tc} 底分`,
      deltaChips: tc,
      tileId: tile.id,
      chipsAfter: chips,
      multAfter: roundMult(mult),
    });

    if (tile.material === 'red') {
      chips += 30;
      mult += 4;
      steps.push({
        id: `s_${stepIdx++}`,
        sourceType: 'material',
        label: '赤宝牌',
        detail: `${tileLabel(tile)}：+30 底分 · +4 倍率`,
        deltaChips: 30,
        deltaMult: 4,
        tileId: tile.id,
        chipsAfter: chips,
        multAfter: roundMult(mult),
      });
    } else if (tile.material === 'gold') {
      chips += 25;
      goldEarned += 3;
      steps.push({
        id: `s_${stepIdx++}`,
        sourceType: 'material',
        label: '黄金牌',
        detail: `${tileLabel(tile)}：+25 底分 · +$3`,
        deltaChips: 25,
        deltaGold: 3,
        tileId: tile.id,
        chipsAfter: chips,
        multAfter: roundMult(mult),
      });
    } else if (tile.material === 'steel') {
      mult = roundMult(mult * 1.3);
      steps.push({
        id: `s_${stepIdx++}`,
        sourceType: 'material',
        label: '钢铁牌',
        detail: `${tileLabel(tile)}：×1.3 倍率`,
        mulMult: 1.3,
        tileId: tile.id,
        chipsAfter: chips,
        multAfter: mult,
      });
    } else if (tile.material === 'glass') {
      mult = roundMult(mult * 1.6);
      const willShatter = !ctx.dryRun && rng() < 0.25;
      if (willShatter) shatteredTileIds.push(tile.id);
      steps.push({
        id: `s_${stepIdx++}`,
        sourceType: 'material',
        label: '玻璃牌',
        detail: willShatter
          ? `${tileLabel(tile)}：×1.6 倍率（咔嚓碎裂！）`
          : `${tileLabel(tile)}：×1.6 倍率`,
        mulMult: 1.6,
        tileId: tile.id,
        chipsAfter: chips,
        multAfter: mult,
      });
    } else if (tile.material === 'wild') {
      chips += 25;
      mult += 3;
      steps.push({
        id: `s_${stepIdx++}`,
        sourceType: 'material',
        label: '百搭赖子',
        detail: '万能魔力：+25 底分 · +3 倍率',
        deltaChips: 25,
        deltaMult: 3,
        tileId: tile.id,
        chipsAfter: chips,
        multAfter: roundMult(mult),
      });
    }
  }

  // 2.5 杠牌独立暴击 & 副露攻势（每组副露 +1 倍率，补偿门清番型损失）
  const kanCount = openMelds.filter(
    (m) => m.type === 'minkan' || m.type === 'ankan' || m.type === 'kakan'
  ).length;
  if (openMelds.length > 0 && structure.isWin) {
    const dm = openMelds.length;
    mult = roundMult(mult + dm);
    steps.push({
      id: `s_${stepIdx++}`,
      sourceType: 'context',
      label: `副露攻势 ×${openMelds.length}`,
      detail: `每组副露 +1 倍率（共 +${dm}）`,
      deltaMult: dm,
      chipsAfter: chips,
      multAfter: mult,
    });
  }
  if (kanCount > 0) {
    const dc = kanCount * 45;
    const factor = roundMult(Math.pow(1.35, kanCount));
    chips += dc;
    mult = roundMult(mult * factor);
    steps.push({
      id: `s_${stepIdx++}`,
      sourceType: 'context',
      label: `开杠暴击 ×${kanCount}`,
      detail: `+${dc} 底分 · ×${factor} 倍率`,
      deltaChips: dc,
      mulMult: factor,
      chipsAfter: chips,
      multAfter: mult,
    });
  }

  // 统计
  const bambooCount = allTiles.filter((t) => t.suit === 's' && t.material !== 'wild').length;
  const pinCount = allTiles.filter((t) => t.suit === 'p' && t.material !== 'wild').length;
  const manCount = allTiles.filter((t) => t.suit === 'm' && t.material !== 'wild').length;
  const honorCount = allTiles.filter((t) => t.suit === 'z' && t.material !== 'wild').length;
  const redCount = allTiles.filter((t) => t.material === 'red').length;
  const goldTileCount = allTiles.filter((t) => t.material === 'gold').length;
  const glassCount = allTiles.filter((t) => t.material === 'glass').length;
  const steelCount = allTiles.filter((t) => t.material === 'steel').length;
  const wildCount = allTiles.filter((t) => t.material === 'wild').length;
  const midTileCount = allTiles.filter(
    (t) => t.material !== 'wild' && t.suit !== 'z' && t.value >= 4 && t.value <= 6
  ).length;
  const terminalOrHonorCount = allTiles.filter(
    (t) => t.material !== 'wild' && (t.suit === 'z' || t.value === 1 || t.value === 9)
  ).length;

  const pairCount = structure.melds.filter((m) => m.type === 'pair').length;
  const seqCount = structure.melds.filter((m) => m.type === 'sequence').length;
  const tripCount = structure.melds.filter((m) => m.type === 'triplet').length;
  const openCount = openMelds.filter((m) => m.type !== 'ankan').length;

  // 3. 护身符从左到右依次触发（支持蓝图复制师复制右侧相邻护身符）
  const applyTalisman = (tal: TalismanDef, prefix = '') => {
    const label = prefix ? `${prefix}${tal.name}` : tal.name;
    switch (tal.id) {
      case 'joker_classic':
        mult += 3;
        steps.push({
          id: `s_${stepIdx++}`,
          sourceType: 'talisman',
          label,
          detail: '+3 倍率',
          deltaMult: 3,
          talismanId: tal.id,
          chipsAfter: chips,
          multAfter: roundMult(mult),
        });
        break;
      case 'bamboo_master':
        if (bambooCount > 0) {
          const dc = bambooCount * 18;
          chips += dc;
          const factor =
            structure.isWin && isFlush && bambooCount >= 5
              ? 1.75
              : bambooCount >= 8
                ? 1.55
                : bambooCount >= 5
                  ? 1.25
                  : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              factor > 1
                ? `${bambooCount} 张条子：+${dc} 底分 · ×${factor} 倍率`
                : `${bambooCount} 张条子：+${dc} 底分`,
            deltaChips: dc,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'coin_collector':
        if (pinCount > 0) {
          const dm = roundMult(pinCount * 2);
          mult = roundMult(mult + dm);
          const factor =
            structure.isWin && isFlush && pinCount >= 5
              ? 1.65
              : pinCount >= 8
                ? 1.45
                : pinCount >= 5
                  ? 1.2
                  : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              factor > 1
                ? `${pinCount} 张筒子：+${dm} 倍率 · ×${factor} 倍率`
                : `${pinCount} 张筒子：+${dm} 倍率`,
            deltaMult: dm,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'ten_thousand_wealth':
        if (manCount > 0) {
          const dc = manCount * 16;
          chips += dc;
          const dg = manCount >= 5 ? 4 : 0;
          goldEarned += dg;
          const factor = manCount >= 8 ? 1.5 : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          const parts = [`+${dc} 底分`];
          if (dg > 0) parts.push(`+$${dg}`);
          if (factor > 1) parts.push(`×${factor} 倍率`);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${manCount} 张万子：${parts.join(' · ')}`,
            deltaChips: dc,
            deltaGold: dg || undefined,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'pair_dancer':
        if (pairCount > 0) {
          const dm = pairCount * 3;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${pairCount} 个对子：+${dm} 倍率`,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'sequence_wind':
        if (seqCount > 0) {
          const dc = seqCount * 22;
          const dm = seqCount * 2;
          chips += dc;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${seqCount} 组顺子：+${dc} 底分 · +${dm} 倍率`,
            deltaChips: dc,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'furo_bandit':
        if (openCount > 0) {
          const dc = openCount * 35;
          const dm = openCount * 3;
          chips += dc;
          mult += dm;
          const factor = openCount >= 2 ? 1.25 : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              factor > 1
                ? `${openCount} 组副露：+${dc} 底分 · +${dm} 倍率 · ×${factor} 倍率`
                : `${openCount} 组副露：+${dc} 底分 · +${dm} 倍率`,
            deltaChips: dc,
            deltaMult: dm,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'golden_abacus': {
        const stacks = Math.floor(Math.max(0, ctx.gold) / 5);
        if (stacks > 0) {
          const dm = stacks * 2;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `持有 $${ctx.gold}：+${dm} 倍率`,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      }
      case 'menzen_master':
        if (structure.isWin && ctx.isMenzen) {
          mult = roundMult(mult * 2.0);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: '门前清胡牌：×2.0 倍率',
            mulMult: 2.0,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'ron_hunter':
        if (structure.isWin && !ctx.isTsumo) {
          mult = roundMult(mult * 1.65);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: '荣和捉炮：×1.65 倍率',
            mulMult: 1.65,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'tsumo_god':
        if (structure.isWin && ctx.isTsumo) {
          mult = roundMult(mult * 1.75);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: '自摸胡牌：×1.75 倍率',
            mulMult: 1.75,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'iron_fortress':
        if (tripCount > 0) {
          const dc = tripCount * 40;
          chips += dc;
          let factor = roundMult(Math.pow(1.35, tripCount));
          if (kanCount > 0) factor = roundMult(factor * 1.25);
          mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              kanCount > 0
                ? `${tripCount} 组刻子含杠：+${dc} 底分 · ×${factor} 倍率`
                : `${tripCount} 组刻子/杠：+${dc} 底分 · ×${factor} 倍率`,
            deltaChips: dc,
            mulMult: factor,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'honor_emperor':
        if (honorCount > 0) {
          const dc = honorCount * 24;
          chips += dc;
          const hasHonorTriplet = structure.melds.some(
            (m) => m.type === 'triplet' && m.baseKind >= 27
          );
          const factor = !structure.isWin
            ? 1
            : hasHonorTriplet
              ? 2.2
              : honorCount >= 2
                ? 1.6
                : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              hasHonorTriplet
                ? `${honorCount} 张字牌含字刻：+${dc} 底分 · ×${factor} 倍率`
                : factor > 1
                  ? `${honorCount} 张字牌：+${dc} 底分 · ×${factor} 倍率`
                  : `${honorCount} 张字牌：+${dc} 底分（≥2 张起触发乘算）`,
            deltaChips: dc,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'red_dragon_soul':
        if (redCount > 0) {
          const dm = redCount * 5;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${redCount} 张赤宝牌：+${dm} 倍率`,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'glass_prism':
        if (glassCount > 0) {
          const factor = roundMult(Math.pow(1.35, glassCount));
          mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${glassCount} 张玻璃牌：×${factor} 倍率`,
            mulMult: factor,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'steel_resonance':
        if (steelCount > 0) {
          const dc = steelCount * 28;
          const dm = steelCount * 3;
          chips += dc;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${steelCount} 张钢铁牌：+${dc} 底分 · +${dm} 倍率`,
            deltaChips: dc,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'flush_monarch':
        if (structure.isWin && isFlush) {
          mult = roundMult(mult * 2.4);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: '达成一色番型：×2.4 倍率',
            mulMult: 2.4,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'wild_alchemist':
        if (wildCount > 0) {
          const factor = roundMult(Math.pow(1.55, wildCount));
          mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${wildCount} 张百搭赖子：×${factor} 倍率`,
            mulMult: factor,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'aegis_shield':
        chips += 20;
        steps.push({
          id: `s_${stepIdx++}`,
          sourceType: 'talisman',
          label,
          detail: '护体稳心：+20 底分（挨炸时被动减伤 35%）',
          deltaChips: 20,
          talismanId: tal.id,
          chipsAfter: chips,
          multAfter: roundMult(mult),
        });
        break;
      case 'comeback_dice': {
        const streak = ctx.lossStreak ?? (ctx.lostLastHand ? 1 : 0);
        if (structure.isWin && streak >= 1) {
          const isDeep = streak >= 2;
          const dc = isDeep ? 100 : 50;
          const factor = isDeep ? 1.55 : 1.25;
          chips += dc;
          mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: isDeep
              ? `连败 ${streak} 局绝地满额反杀：+${dc} 底分 · ×${factor} 倍率`
              : `上局未胡蓄力反杀：+${dc} 底分 · ×${factor} 倍率`,
            deltaChips: dc,
            mulMult: factor,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      }
      case 'lucky_gambler': {
        if (structure.isWin) {
          const jackpot = ctx.dryRun ? true : rng() < 0.5;
          if (jackpot) {
            mult = roundMult(mult * 2.5);
            steps.push({
              id: `s_${stepIdx++}`,
              sourceType: 'talisman',
              label,
              detail: '🎲 掷出大吉！×2.5 倍率',
              mulMult: 2.5,
              talismanId: tal.id,
              chipsAfter: chips,
              multAfter: mult,
            });
          } else {
            mult = roundMult(mult + 2);
            steps.push({
              id: `s_${stepIdx++}`,
              sourceType: 'talisman',
              label,
              detail: '🎲 未中大奖，保底 +2 倍率',
              deltaMult: 2,
              talismanId: tal.id,
              chipsAfter: chips,
              multAfter: mult,
            });
          }
        }
        break;
      }
      case 'mid_tile_king':
        if (midTileCount > 0) {
          const dc = midTileCount * 20;
          const dm = midTileCount * 2;
          chips += dc;
          mult += dm;
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${midTileCount} 张 4/5/6 中张：+${dc} 底分 · +${dm} 倍率`,
            deltaChips: dc,
            deltaMult: dm,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'terminal_crusher':
        if (terminalOrHonorCount > 0) {
          const dc = terminalOrHonorCount * 25;
          chips += dc;
          const factor = structure.isWin && terminalOrHonorCount >= 4 ? 1.6 : 1;
          if (factor > 1) mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail:
              factor > 1
                ? `${terminalOrHonorCount} 张幺九/字牌：+${dc} 底分 · ×${factor} 倍率`
                : `${terminalOrHonorCount} 张幺九/字牌：+${dc} 底分`,
            deltaChips: dc,
            mulMult: factor > 1 ? factor : undefined,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: roundMult(mult),
          });
        }
        break;
      case 'underdog_comeback':
        if (structure.isWin && ctx.points < 25000) {
          mult = roundMult(mult * 2.2);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `当前 ${ctx.points.toLocaleString()} 点处于劣势：×2.2 倍率！`,
            mulMult: 2.2,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      case 'rich_tycoon': {
        const stacks = Math.floor(Math.max(0, ctx.gold) / 5) + goldTileCount;
        if (stacks > 0) {
          const dc = stacks * 25;
          const factor = Math.min(2.5, roundMult(Math.pow(1.12, stacks)));
          chips += dc;
          mult = roundMult(mult * factor);
          steps.push({
            id: `s_${stepIdx++}`,
            sourceType: 'talisman',
            label,
            detail: `${stacks} 层财富共鸣：+${dc} 底分 · ×${factor} 倍率`,
            deltaChips: dc,
            mulMult: factor,
            talismanId: tal.id,
            chipsAfter: chips,
            multAfter: mult,
          });
        }
        break;
      }
      default:
        break;
    }
  };

  for (let i = 0; i < talismans.length; i++) {
    const tal = talismans[i];
    if (tal.id === 'blueprint_mirror') {
      const right = talismans[i + 1];
      if (right && right.id !== 'blueprint_mirror') {
        applyTalisman(right, '🗺️ 蓝图复制·');
      }
    } else {
      applyTalisman(tal);
    }
  }

  const finalChips = Math.max(10, Math.round(chips));
  const finalMult = Math.max(1, roundMult(mult));
  // 适度取整到 100 点，并按复杂度档位应用满贯软封顶（轻度/标准 12k~24k，狂欢 18k~36k）
  const preset = getComplexityPreset(ctx.complexity);
  const rawScore = Math.round(finalChips * finalMult);
  const SOFT_CAP_START = preset.softCapStart;
  const HARD_CAP = preset.hardCap;
  let adjustedScore = rawScore;
  let softCapNote: string | undefined;
  if (rawScore > SOFT_CAP_START) {
    adjustedScore = Math.min(HARD_CAP, SOFT_CAP_START + Math.round((rawScore - SOFT_CAP_START) * 0.5));
    const cappedRounded = Math.round(adjustedScore / 100) * 100;
    const isHard = adjustedScore >= HARD_CAP;
    softCapNote = isHard
      ? `理论 ${rawScore.toLocaleString()} → 达${preset.name.split(' ')[0]}封顶上限 ${HARD_CAP.toLocaleString()} 点`
      : `理论 ${rawScore.toLocaleString()} → 超 ${SOFT_CAP_START.toLocaleString()} 部分折半为 ${cappedRounded.toLocaleString()} 点`;
    steps.push({
      id: `s_${stepIdx++}`,
      sourceType: 'context',
      label: isHard ? '满贯硬封顶' : '满贯软封顶',
      detail: softCapNote,
      chipsAfter: finalChips,
      multAfter: finalMult,
    });
  }
  const totalScore = Math.max(1000, Math.round(adjustedScore / 100) * 100);

  return {
    structure,
    yakuList,
    steps,
    baseChips,
    finalChips,
    finalMult,
    rawScore,
    softCapNote,
    totalScore,
    goldEarned,
    shatteredTileIds,
  };
}

export function scoreMahjongWin(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[],
  talismans: readonly TalismanDef[],
  yakuLevels: Record<YakuId, number>,
  ctx: MahjongScoreContext
): ScoreResult {
  const allTiles: Tile[] = [
    ...closedTiles,
    ...openMelds.flatMap((om) => om.tiles),
  ];
  const candidates = evaluateAllWinStructures(closedTiles, openMelds);
  if (candidates.length === 0) {
    const partial = buildPartialStructure(closedTiles, openMelds);
    return scoreSingle(allTiles, openMelds, partial, talismans, yakuLevels, ctx);
  }

  let best: ScoreResult | null = null;
  for (const struct of candidates) {
    const res = scoreSingle(allTiles, openMelds, struct, talismans, yakuLevels, {
      ...ctx,
      dryRun: true,
    });
    if (!best || res.totalScore > best.totalScore) {
      best = res;
    }
  }

  if (!ctx.dryRun && best) {
    return scoreSingle(allTiles, openMelds, best.structure, talismans, yakuLevels, ctx);
  }
  return best!;
}
