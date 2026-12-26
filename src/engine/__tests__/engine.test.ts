import { describe, expect, it } from 'vitest';
import {
  analyzeTenpai,
  canWinWithTile,
  evaluateAllWinStructures,
  evaluateHandStructure,
  getWaitingKinds,
} from '../handEval';
import { createDefaultYakuLevels, scoreMahjongWin } from '../scoring';
import { parseHandNotation } from '../tiles';
import { getTalismanById } from '../talismans';
import {
  applySeatAction,
  buildSeatObservation,
  buyTableShopItem,
  computeVisibleKindCounts,
  confirmHandoff,
  createInitialTableState,
  createPresetSeatConfigs,
  ensureTurnTileDrawn,
  forceDrawSettlement,
  getClaimOptionsForSeat,
  getLegalActionsForSeat,
  getSwapSkillCost,
  playerDiscardTile,
  playerRespondClaim,
  playerUseSwapSkill,
  playerUseTargetedSwap,
  proceedAfterSettlement,
  startNextHand,
  stepAiTurn,
} from '../table';
import type { OpenMeld, SeatState } from '../types';

describe('四人麻将副露胡牌与听牌 handEval', () => {
  it('能正确判定标准 4 面子 1 雀头与七对子胡牌', () => {
    const std = parseHandNotation('123m 456m 789p 234s 55z');
    expect(evaluateHandStructure(std).isWin).toBe(true);

    const seven = parseHandNotation('22m 33m 44p 55p 66p 77s 88s');
    expect(evaluateAllWinStructures(seven).some((w) => w.winType === 'seven_pairs')).toBe(true);
  });

  it('支持带副露（吃/碰/杠）的暗牌胡牌与听牌分析', () => {
    const openMeld: OpenMeld = {
      id: 'om1',
      type: 'pon',
      tiles: parseHandNotation('555z'),
      baseKind: 31,
      fromSeat: 1,
    };
    const closed10 = parseHandNotation('12m 456p 789s 22m');
    const waits = getWaitingKinds(closed10, [openMeld]);
    expect(waits).toContain(2);
    expect(canWinWithTile(closed10, parseHandNotation('3m')[0], [openMeld])).toBe(true);

    const closed11 = parseHandNotation('123m 456p 789s 22m');
    expect(evaluateHandStructure(closed11, [openMeld]).isWin).toBe(true);
  });

  it('支持百搭赖子补面子与高速听牌分析', () => {
    const closed14 = parseHandNotation('23m 456m 789p 234s 55m W');
    expect(analyzeTenpai(closed14, []).isWin).toBe(true);
  });
});

describe('算番管线 scoring（含门清/自摸/副露/荣和）', () => {
  it('门清自摸 + 清一色 + 一色霸主护身符正确叠乘', () => {
    const hand = parseHandNotation('234m 234m 345m 567m 88m');
    const talismans = [
      getTalismanById('menzen_master')!,
      getTalismanById('tsumo_god')!,
      getTalismanById('flush_monarch')!,
    ];
    const res = scoreMahjongWin(hand, [], talismans, createDefaultYakuLevels(), {
      isTsumo: true,
      isMenzen: true,
      gold: 5,
      points: 25000,
      dryRun: true,
    });
    expect(res.yakuList.some((y) => y.id === 'menzen_tsumo')).toBe(true);
    expect(res.yakuList.some((y) => y.id === 'full_flush')).toBe(true);
    expect(res.totalScore).toBeGreaterThan(20000);
  });

  it('副露霸王与点炮猎手在吃碰荣和时正常触发', () => {
    const openMeld: OpenMeld = {
      id: 'om_chi',
      type: 'chi',
      tiles: parseHandNotation('123m'),
      baseKind: 0,
      fromSeat: 3,
    };
    const closed = parseHandNotation('456m 789p 222s 55z');
    const res = scoreMahjongWin(
      closed,
      [openMeld],
      [getTalismanById('furo_bandit')!, getTalismanById('ron_hunter')!],
      createDefaultYakuLevels(),
      { isTsumo: false, isMenzen: false, gold: 0, points: 25000, dryRun: true }
    );
    expect(res.steps.some((s) => s.talismanId === 'furo_bandit')).toBe(true);
    expect(res.steps.some((s) => s.talismanId === 'ron_hunter')).toBe(true);
  });

  it('开杠触发独立暴击奖励（+45 底分、×1.35 倍率）且条件宗师护身符强于微笑小丑', () => {
    const kanMeld: OpenMeld = {
      id: 'om_kan',
      type: 'ankan',
      tiles: parseHandNotation('5555z'),
      baseKind: 31,
    };
    const closed = parseHandNotation('123m 456p 789s 22m');
    const withJoker = scoreMahjongWin(
      closed,
      [kanMeld],
      [getTalismanById('joker_classic')!],
      createDefaultYakuLevels(),
      { isTsumo: true, isMenzen: true, gold: 0, points: 25000, dryRun: true }
    );
    const withEmperor = scoreMahjongWin(
      closed,
      [kanMeld],
      [getTalismanById('honor_emperor')!],
      createDefaultYakuLevels(),
      { isTsumo: true, isMenzen: true, gold: 0, points: 25000, dryRun: true }
    );
    expect(withJoker.steps.some((s) => s.label.includes('开杠暴击'))).toBe(true);
    expect(withEmperor.totalScore).toBeGreaterThan(withJoker.totalScore);
  });
});

describe('多真人/人机自由配置与外部 AI 接口 table', () => {
  it('只能吃上家(seat 3)，不能吃对家(seat 2)', () => {
    const seat0: SeatState = {
      seat: 0,
      controller: 'human',
      name: '你',
      title: '测试',
      avatar: '🐼',
      isHuman: true,
      personality: 'balanced',
      points: 25000,
      gold: 8,
      hand: parseHandNotation('23m 77p 88s 111z 222z'),
      drawnTile: null,
      openMelds: [],
      discards: [],
      talismans: [],
      swapSkillLeft: 2,
    };
    const tile1m = parseHandNotation('1m')[0];
    expect(getClaimOptionsForSeat(seat0, tile1m, 3).some((o) => o.type === 'chi')).toBe(true);
    expect(getClaimOptionsForSeat(seat0, tile1m, 2).some((o) => o.type === 'chi')).toBe(false);
  });

  it('0 真人 + 4 人机观战模式可完整自动跑完一局，点数总和恒为 100000', () => {
    let s = createInitialTableState(createPresetSeatConfigs(0), () => 0.41);
    expect(s.phase).toBe('ai_thinking');
    expect(s.activeHumanSeat).toBeNull();
    for (let i = 0; i < 200 && s.phase === 'ai_thinking'; i++) {
      s = stepAiTurn(s, () => 0.85);
    }
    expect(s.phase).toBe('hand_settlement');
    expect(s.seats.reduce((sum, x) => sum + x.points, 0)).toBe(100000);
  });

  it('2 真人 + 2 人机模式会触发防偷看交接屏 handoffToSeat', () => {
    let s = createInitialTableState(createPresetSeatConfigs(2), () => 0.3);
    expect(s.activeHumanSeat).toBe(0);
    // 玩家 1 切牌
    const dropId = s.seats[0].drawnTile!.id;
    s = playerDiscardTile(s, dropId, () => 0.99);
    // 应该轮到 seat 1（第二位真人）并且挂起防偷看交接
    if (s.phase === 'claim_prompt' && s.claimSeat === 1) {
      expect(s.handoffToSeat).toBe(1);
      s = confirmHandoff(s);
      expect(s.activeHumanSeat).toBe(1);
      s = playerRespondClaim(s, 'pass', () => 0.99);
    } else if (s.phase === 'player_turn' && s.currentSeat === 1) {
      expect(s.handoffToSeat).toBe(1);
      s = confirmHandoff(s);
      expect(s.activeHumanSeat).toBe(1);
    }
    expect(s.handoffToSeat).toBeNull();
  });

  it('偷天换日特技消耗次数并保持手牌总数与牌山守恒', () => {
    const s0 = createInitialTableState(createPresetSeatConfigs(1), () => 0.25);
    const targetId = s0.seats[0].hand[0].id;
    const s1 = playerUseSwapSkill(s0, targetId);
    expect(s1.seats[0].swapSkillLeft).toBe(s0.seats[0].swapSkillLeft - 1);
    expect(s1.wall.length).toBe(s0.wall.length);
  });

  it('外部大模型决策接口 getLegalActionsForSeat / buildSeatObservation / applySeatAction 可驱动对局', () => {
    let s = createInitialTableState(createPresetSeatConfigs(0), () => 0.33);
    s = ensureTurnTileDrawn(s, s.currentSeat);
    const obs = buildSeatObservation(s, s.currentSeat);
    expect(obs).toContain('你的暗牌');
    const legal = getLegalActionsForSeat(s, s.currentSeat);
    expect(legal.length).toBeGreaterThan(0);
    const firstDiscard = legal.find((a) => a.kind === 'discard')!;
    s = applySeatAction(s, s.currentSeat, firstDiscard, '先切一张孤张', () => 0.9);
    expect(s.seats[0].lastThought).toBe('先切一张孤张');
  });

  it('商店购买牌山注魔后开启下一局正常注入赖子并轮庄', () => {
    let s = createInitialTableState(createPresetSeatConfigs(1), () => 0.5);
    s = { ...s, phase: 'hand_settlement' };
    s = proceedAfterSettlement(s, () => 0.5);
    expect(s.phase).toBe('shop');

    const modItem = {
      id: 'test_mod_wild',
      kind: 'mod' as const,
      price: 7,
      purchased: false,
      mod: { id: 'inject_wild' as const, name: '赖子涌泉', icon: '🃏', price: 7, desc: 'test' },
    };
    const nextSeats = s.seats.map((seat, i) =>
      i === 0 ? { ...seat, gold: 20 } : seat
    ) as typeof s.seats;
    s = { ...s, seats: nextSeats, gold: 20, shopItems: [modItem, ...s.shopItems] };
    s = buyTableShopItem(s, 'test_mod_wild');
    expect(s.tableMods.extraWilds).toBe(2);

    const next = startNextHand(s, () => 0.5);
    expect(next.handNumber).toBe(2);
    expect(next.dealerSeat).toBe(1);
  });

  it('【偷天换日】递增收费($0->$1->$2)且【千手秘术】/【起手赖子契约】按座位私有', () => {
    let s = createInitialTableState(createPresetSeatConfigs(2), () => 0.2);
    const gold0 = s.seats[0].gold;
    // 第 1 次免费
    expect(getSwapSkillCost(s.seats[0])).toBe(0);
    s = playerUseSwapSkill(s, s.seats[0].hand[0].id);
    expect(s.seats[0].gold).toBe(gold0);
    // 第 2 次收费 $1
    expect(getSwapSkillCost(s.seats[0])).toBe(1);
    s = playerUseSwapSkill(s, s.seats[0].hand[0].id);
    expect(s.seats[0].gold).toBe(gold0 - 1);
    // 第 3 次起收费 $2
    expect(getSwapSkillCost(s.seats[0])).toBe(2);

    // 私有契约隔离：给 seat 0 买千手秘术与起手赖子契约，不应影响 seat 1
    s = {
      ...s,
      phase: 'shop',
      shopSeat: 0,
      shopItems: [
        {
          id: 'p_swap',
          kind: 'mod',
          price: 6,
          purchased: false,
          mod: { id: 'extra_swap_skill', name: '千手秘术', icon: '⚡', price: 6, desc: '' },
        },
      ],
    };
    const nextSeats = s.seats.map((seat, i) =>
      i === 0 ? { ...seat, gold: 20 } : seat
    ) as typeof s.seats;
    s = { ...s, seats: nextSeats };
    s = buyTableShopItem(s, 'p_swap');
    expect(s.seats[0].freeSwapBonus).toBe(1);
    expect(s.seats[1].freeSwapBonus ?? 0).toBe(0);
  });

  it('定向花色换牌必出目标花色并扣除 1 次换牌额度（标准档首换 $1，第 2 次 $3）', () => {
    const s0 = createInitialTableState(createPresetSeatConfigs(1), () => 0.31);
    const goldBefore = s0.seats[0].gold;
    const s1 = playerUseTargetedSwap(s0, s0.seats[0].hand[0].id, 'p');
    expect(s1.seats[0].gold).toBe(goldBefore - 1);
    expect(s1.seats[0].swapSkillLeft).toBe(s0.seats[0].swapSkillLeft - 1);
    expect(s1.seats[0].drawnTile?.suit).toBe('p');
    const s2 = playerUseTargetedSwap(s1, s1.seats[0].hand[0].id, 'p');
    expect(s2.seats[0].gold).toBe(goldBefore - 4);
  });

  it('【回归】吃/碰后严禁多摸牌（杜绝大相公），总牌数恒为 14 且可正常自摸胡牌', () => {
    let s = createInitialTableState(createPresetSeatConfigs(4), () => 0.22);
    // 构造 seat 1 持有两张 5z 可碰 seat 0 打出的 5z，且碰完切 1 张后即听牌
    const target5z = parseHandNotation('5z')[0];
    const seat0Hand = parseHandNotation('123m 456m 789p 234s 9m');
    const seat1Hand = parseHandNotation('55z 123m 456p 78s 22s 9m'); // 13张
    const nextSeats = s.seats.map((seat, idx) => {
      if (idx === 0) return { ...seat, hand: seat0Hand, drawnTile: target5z };
      if (idx === 1) return { ...seat, hand: seat1Hand, drawnTile: null };
      return seat;
    }) as typeof s.seats;
    s = { ...s, seats: nextSeats, currentSeat: 0, phase: 'player_turn' };

    // seat 0 打出红中 -> seat 1 收到碰牌响应
    s = playerDiscardTile(s, target5z.id, () => 0.9);
    expect(s.phase).toBe('claim_prompt');
    expect(s.claimSeat).toBe(1);
    const ponOpt = s.pendingClaims.find((c) => c.type === 'pon')!;
    expect(ponOpt).toBeTruthy();

    // seat 1 碰红中
    s = playerRespondClaim(s, ponOpt, () => 0.9);
    expect(s.phase).toBe('player_turn');
    expect(s.currentSeat).toBe(1);
    // 碰后即使外部 AI 引擎调用 ensureTurnTileDrawn 也绝对不得多摸牌！
    const wallBefore = s.wall.length;
    s = ensureTurnTileDrawn(s, 1);
    expect(s.wall.length).toBe(wallBefore);
    const s1 = s.seats[1];
    const totalCount = s1.hand.length + (s1.drawnTile ? 1 : 0) + s1.openMelds.length * 3;
    expect(totalCount).toBe(14);
    expect(s1.hand.length + (s1.drawnTile ? 1 : 0)).toBe(11);
  });

  it('【回归】4 真人多方响应同一张舍牌连续点「过」绝不触发死循环', () => {
    let s = createInitialTableState(createPresetSeatConfigs(4), () => 0.45);
    const drop5p = parseHandNotation('5p')[0];
    const nextSeats = s.seats.map((seat, idx) => {
      if (idx === 0) {
        return { ...seat, hand: parseHandNotation('123m 456m 789s 11z 22z'), drawnTile: drop5p };
      }
      if (idx === 1) {
        // 下家既能吃(46p)也能碰(55p)
        return { ...seat, hand: parseHandNotation('46p 123m 789m 11s 22s 9z 9z'), drawnTile: null };
      }
      if (idx === 2) {
        // 对家能碰 5p
        return { ...seat, hand: parseHandNotation('55p 123s 456s 789m 11z 33z'), drawnTile: null };
      }
      return { ...seat, hand: parseHandNotation('19m 19p 19s 1234567z'), drawnTile: null };
    }) as typeof s.seats;
    s = { ...s, seats: nextSeats, currentSeat: 0, phase: 'player_turn' };

    s = playerDiscardTile(s, drop5p.id, () => 0.9);
    expect(s.phase).toBe('claim_prompt');
    const firstClaimer = s.claimSeat!;
    s = playerRespondClaim(s, 'pass', () => 0.9);
    // 第二位响应方应该是另一位，绝不会回到 firstClaimer
    expect(s.phase).toBe('claim_prompt');
    expect(s.claimSeat).not.toBe(firstClaimer);
    s = playerRespondClaim(s, 'pass', () => 0.9);
    // 两家全过后必须直接进入下家摸牌阶段，不再弹窗！
    expect(s.phase).toBe('player_turn');
    expect(s.currentSeat).toBe(1);
    expect(s.claimSkippedSeats ?? []).toEqual([]);
  });

  it('【回归】听牌分析扣除牌河已见绝张并优先推荐高剩余进张切法', () => {
    let s = createInitialTableState(createPresetSeatConfigs(1), () => 0.12);
    // 手牌：123m 456p 78s 22m 99z + 摸到 5m（切9z错；改为切 2m 听 6s/9s vs 切 9z 听绝张）
    // 构造经典双听对比：123m 456p 789s 22m 99p + 6m -> 切6m 听 2m(2张)与9p(2张)；
    // 更直观：123m 456m 789s 33p 89p + 2p -> 切 8p 或 9p？
    // 构造：123m 456m 789s 45p 88p + 8p(共3张8p?不行) -> 切 2p 听 7p(绝张) vs 切 7p 听 2p(剩3张)
    // 手牌 14 张：123m 456m 789s 34p 99s + 5p? 不，直接用两张单吊：123m 456m 789s 222p 1z 2z
    // 切 1z 听单吊 2z；切 2z 听单吊 1z。如果牌河里已有 3 张 2z（加手里1张=绝张0），必须优先推荐切 2z 听 1z！
    const closed14 = parseHandNotation('123m 456m 789s 222p 1z 2z');
    const three2z = parseHandNotation('2z 2z 2z');
    const nextSeats = s.seats.map((seat, idx) => {
      if (idx === 0) return { ...seat, hand: closed14.slice(0, 13), drawnTile: closed14[13], discards: [] };
      if (idx === 1) return { ...seat, discards: three2z };
      return seat;
    }) as typeof s.seats;
    s = { ...s, seats: nextSeats };
    const vis = computeVisibleKindCounts(s, 0);
    const analysis = analyzeTenpai(closed14, [], vis);
    expect(analysis.discardRecommendations.length).toBe(2);
    // 切 2z 听 1z(剩3) 必须排在 切 1z 听 2z(绝张0) 前面！
    expect(analysis.discardRecommendations[0].discardKind).toBe(28); // 2z
    expect(analysis.discardRecommendations[0].totalRemaining).toBe(3);
    expect(analysis.discardRecommendations[1].totalRemaining).toBe(0);
  });

  it('【回归】AI 换牌挑废牌严禁拆对子与材质牌，且定向换花色按护身符开放', () => {
    let s = createInitialTableState(createPresetSeatConfigs(4), () => 0.18);
    // 手牌全是成品与对子 + 1张孤张 9m，且持有【聚宝筒神】
    const hand13 = parseHandNotation('123p 456p 55z 66z 77z 9m');
    const drawn = parseHandNotation('8p')[0];
    const nextSeats = s.seats.map((seat, idx) =>
      idx === 0
        ? {
            ...seat,
            hand: hand13,
            drawnTile: drawn,
            gold: 6,
            swapSkillLeft: 2,
            talismans: [getTalismanById('coin_collector')!],
          }
        : seat
    ) as typeof s.seats;
    s = { ...s, seats: nextSeats, currentSeat: 0, phase: 'player_turn' };
    const actions = getLegalActionsForSeat(s, 0);
    const swapAct = actions.find((a) => a.kind === 'swap')!;
    expect(swapAct).toBeTruthy();
    // 绝不能拆 55z/66z/77z 对子，必须选中孤张九万！
    expect(swapAct.label).toContain('九万');
    const targetedPin = actions.find((a) => a.kind === 'targeted_swap' && a.targetSuit === 'p');
    expect(targetedPin).toBeTruthy();
    expect(targetedPin!.label).toContain('耗1次-$1');
  });

  it('【回归】满贯软封顶（<=24,000）与 forceDrawSettlement 完整流局罚符生效', () => {
    const hand = parseHandNotation('234m 234m 345m 567m 88m');
    const talismans = [
      getTalismanById('menzen_master')!,
      getTalismanById('tsumo_god')!,
      getTalismanById('flush_monarch')!,
      getTalismanById('ten_thousand_wealth')!,
    ];
    const res = scoreMahjongWin(hand, [], talismans, createDefaultYakuLevels(), {
      isTsumo: true,
      isMenzen: true,
      gold: 10,
      points: 25000,
      dryRun: true,
    });
    expect(res.totalScore).toBeLessThanOrEqual(24000);
    expect(res.totalScore).toBeGreaterThan(20000);

    const s0 = createInitialTableState(createPresetSeatConfigs(4), () => 0.4);
    const drawnEnd = forceDrawSettlement(s0);
    expect(drawnEnd.phase).toBe('hand_settlement');
    expect(drawnEnd.settlement?.kind).toBe('draw');
    expect(drawnEnd.seats.reduce((acc, x) => acc + x.points, 0)).toBe(100000);
  });

  it('副露攻势每组副露 +1 倍率，且花色护身符按阶梯乘算（5张/8张/一色）', () => {
    const hand8Pin = parseHandNotation('123p 456p 78p 222m 99m');
    const hand5Pin = parseHandNotation('123p 45p 222m 333s 99m');
    const coinTal = [getTalismanById('coin_collector')!];
    const r5 = scoreMahjongWin(hand5Pin, [], coinTal, createDefaultYakuLevels(), {
      isTsumo: true,
      isMenzen: true,
      gold: 0,
      points: 25000,
      dryRun: true,
    });
    const r8 = scoreMahjongWin(hand8Pin, [], coinTal, createDefaultYakuLevels(), {
      isTsumo: true,
      isMenzen: true,
      gold: 0,
      points: 25000,
      dryRun: true,
    });
    expect(r8.totalScore).toBeGreaterThan(r5.totalScore);
    const openMeld: OpenMeld = {
      id: 'om_furo',
      type: 'pon',
      tiles: parseHandNotation('222m'),
      baseKind: 1,
      fromSeat: 1,
    };
    const rFuro = scoreMahjongWin(
      parseHandNotation('123p 456p 789s 99m'),
      [openMeld],
      [],
      createDefaultYakuLevels(),
      { isTsumo: false, isMenzen: false, gold: 0, points: 25000, dryRun: true }
    );
    expect(rFuro.steps.some((st) => st.label.includes('副露攻势'))).toBe(true);
  });

  it('【复杂度·轻度戴夫酒馆版】仅含赤宝与2赖子、3槽位、全免费换牌、极简商店无注魔秘籍', () => {
    let s = createInitialTableState(createPresetSeatConfigs(1), () => 0.35, 'lite');
    expect(s.complexity).toBe('lite');
    expect(s.maxTalismans).toBe(3);
    expect(s.maxHands).toBe(4);
    const allTiles = [
      ...s.wall,
      ...s.seats.flatMap((x) => (x.drawnTile ? [...x.hand, x.drawnTile] : x.hand)),
    ];
    expect(
      allTiles.some((t) => t.material === 'gold' || t.material === 'glass' || t.material === 'steel')
    ).toBe(false);
    expect(allTiles.filter((t) => t.material === 'wild').length).toBe(2);

    const gold0 = s.seats[0].gold;
    s = playerUseSwapSkill(s, s.seats[0].hand[0].id);
    s = playerUseSwapSkill(s, s.seats[0].hand[0].id);
    expect(s.seats[0].gold).toBe(gold0);
    expect(getLegalActionsForSeat(s, 0).some((a) => a.kind === 'targeted_swap')).toBe(false);

    s = { ...s, phase: 'hand_settlement' };
    s = proceedAfterSettlement(s, () => 0.4);
    expect(s.phase).toBe('shop');
    expect(s.shopItems.every((i) => i.kind === 'talisman')).toBe(true);
    expect(s.shopItems.length).toBe(3);
  });

  it('【复杂度·狂欢完整小丑版】半庄8局、6槽位、4符豪华商店且【蓝图复制师】正常复制右侧护身符', () => {
    let s = createInitialTableState(createPresetSeatConfigs(1), () => 0.25, 'full');
    expect(s.complexity).toBe('full');
    expect(s.maxHands).toBe(8);
    expect(s.maxTalismans).toBe(6);
    expect(s.seats[0].gold).toBe(10);
    expect(s.seats[0].swapSkillLeft).toBe(3);

    s = { ...s, phase: 'hand_settlement' };
    s = proceedAfterSettlement(s, () => 0.25);
    expect(s.shopItems.filter((i) => i.kind === 'talisman').length).toBe(4);
    expect(s.shopItems.some((i) => i.kind === 'mod')).toBe(true);
    expect(s.shopItems.some((i) => i.kind === 'scroll')).toBe(true);

    const hand = parseHandNotation('234m 234m 345p 567s 88m');
    const single = scoreMahjongWin(
      hand,
      [],
      [getTalismanById('menzen_master')!],
      createDefaultYakuLevels(),
      { isTsumo: true, isMenzen: true, gold: 10, points: 25000, complexity: 'full', dryRun: true }
    );
    const copied = scoreMahjongWin(
      hand,
      [],
      [getTalismanById('blueprint_mirror')!, getTalismanById('menzen_master')!],
      createDefaultYakuLevels(),
      { isTsumo: true, isMenzen: true, gold: 10, points: 25000, complexity: 'full', dryRun: true }
    );
    expect(copied.steps.some((st) => st.label.includes('蓝图复制'))).toBe(true);
    expect(copied.totalScore).toBeGreaterThan(single.totalScore);
  });

  it('【第4轮反馈改造】满贯软封顶透出 rawScore/softCapNote，【金钟护体】格挡35%扣分且四家点数守恒100000', () => {
    // 1. 透明软封顶
    const bigHand = parseHandNotation('234m 234m 345m 567m 88m');
    const bigRes = scoreMahjongWin(
      bigHand,
      [],
      [
        getTalismanById('menzen_master')!,
        getTalismanById('tsumo_god')!,
        getTalismanById('flush_monarch')!,
      ],
      createDefaultYakuLevels(),
      { isTsumo: true, isMenzen: true, gold: 10, points: 25000, complexity: 'standard', dryRun: true }
    );
    expect(bigRes.rawScore).toBeGreaterThan(bigRes.totalScore);
    expect(bigRes.softCapNote).toBeTruthy();

    // 2. 金钟护体格挡荣和伤害 + 守恒 + 复仇赏金
    let s = createInitialTableState(createPresetSeatConfigs(4), () => 0.33, 'standard');
    const drop8m = parseHandNotation('8m')[0];
    const nextSeats = s.seats.map((seat, idx) => {
      if (idx === 0) {
        return {
          ...seat,
          hand: parseHandNotation('123s 456s 789p 11z 22z'),
          drawnTile: drop8m,
          gold: 5,
          talismans: [getTalismanById('aegis_shield')!],
        };
      }
      if (idx === 1) {
        return {
          ...seat,
          hand: parseHandNotation('234m 234m 345m 567m 8m'),
          drawnTile: null,
          talismans: [getTalismanById('flush_monarch')!],
        };
      }
      return seat;
    }) as typeof s.seats;
    s = { ...s, seats: nextSeats, currentSeat: 0, phase: 'player_turn' };
    s = playerDiscardTile(s, drop8m.id, () => 0.9);
    expect(s.phase).toBe('claim_prompt');
    const ronOpt = s.pendingClaims.find((c) => c.type === 'ron')!;
    expect(ronOpt).toBeTruthy();
    s = playerRespondClaim(s, ronOpt, () => 0.9);
    expect(s.phase).toBe('hand_settlement');
    expect(s.settlement?.shieldNotes?.[0]).toContain('金钟护体');
    expect(s.seats.reduce((sum, x) => sum + x.points, 0)).toBe(100000);
    // 伤害被减免，点炮损失必须严格小于原始 totalScore
    expect(Math.abs(s.settlement!.pointDeltas[0])).toBeLessThan(
      s.settlement!.scoreResult!.totalScore
    );
  });

  it('【第4轮反馈改造】传统大番型（清一色/碰碰胡）基础分显著高于平胡+全顺子，【绝地翻盘令】逆风生效', () => {
    const seqHand = parseHandNotation('123m 456p 789s 234m 55p');
    const tripHand = parseHandNotation('111m 444p 777s 222m 55p');
    const rSeq = scoreMahjongWin(seqHand, [], [], createDefaultYakuLevels(), {
      isTsumo: false,
      isMenzen: true,
      gold: 0,
      points: 25000,
      dryRun: true,
    });
    const rTrip = scoreMahjongWin(tripHand, [], [], createDefaultYakuLevels(), {
      isTsumo: false,
      isMenzen: true,
      gold: 0,
      points: 25000,
      dryRun: true,
    });
    expect(rTrip.totalScore).toBeGreaterThan(rSeq.totalScore * 1.4);

    const rComeback1 = scoreMahjongWin(
      seqHand,
      [],
      [getTalismanById('comeback_dice')!],
      createDefaultYakuLevels(),
      { isTsumo: false, isMenzen: true, gold: 0, points: 25000, lossStreak: 1, dryRun: true }
    );
    const rComeback2 = scoreMahjongWin(
      seqHand,
      [],
      [getTalismanById('comeback_dice')!],
      createDefaultYakuLevels(),
      { isTsumo: false, isMenzen: true, gold: 0, points: 25000, lossStreak: 2, dryRun: true }
    );
    expect(rComeback1.steps.some((st) => st.talismanId === 'comeback_dice')).toBe(true);
    expect(rComeback1.totalScore).toBeGreaterThan(rSeq.totalScore);
    expect(rComeback2.totalScore).toBeGreaterThan(rComeback1.totalScore);
  });

  it('【第5轮Astra反馈改造】自摸三家均摊向上进位绝不少收 100 点，并透出清晰 payoutNote 对账明细', () => {
    let s = createInitialTableState(createPresetSeatConfigs(4), () => 0.2, 'standard');
    const closed14 = parseHandNotation('123m 456p 789s 234m 55p');
    const nextSeats = s.seats.map((seat, idx) =>
      idx === 0 ? { ...seat, hand: closed14.slice(0, 13), drawnTile: closed14[13] } : seat
    ) as typeof s.seats;
    s = { ...s, seats: nextSeats, currentSeat: 0, phase: 'player_turn' };
    s = applySeatAction(s, 0, { code: 'tsumo', kind: 'tsumo', label: '自摸胡牌' }, '自摸测试', () => 0.9);
    expect(s.phase).toBe('hand_settlement');
    const score = s.settlement!.scoreResult!.totalScore;
    expect(s.settlement!.pointDeltas[0]).toBeGreaterThanOrEqual(score);
    expect(s.settlement!.payoutNote).toContain('自摸三家均摊');
    expect(s.seats.reduce((acc, x) => acc + x.points, 0)).toBe(100000);
  });
});
