import type { HandStructure, Meld, OpenMeld, TenpaiAnalysis, Tile } from './types';
import { tileKindIndex } from './tiles';

const KIND_COUNT = 34;

function isSpecialWild(tile: Tile): boolean {
  return tile.material === 'wild';
}

function splitCountsAndWilds(hand: readonly Tile[]): { counts: number[]; wildCount: number } {
  const counts = new Array<number>(KIND_COUNT).fill(0);
  let wildCount = 0;
  for (const t of hand) {
    if (isSpecialWild(t)) wildCount++;
    else counts[tileKindIndex(t.suit, t.value)]++;
  }
  return { counts, wildCount };
}

function firstNonZero(counts: number[], start = 0): number {
  for (let i = start; i < KIND_COUNT; i++) {
    if (counts[i] > 0) return i;
  }
  return -1;
}

function canFormMeldsFast(
  counts: number[],
  wilds: number,
  meldsNeeded: number,
  startIdx: number,
  memo: Map<string, boolean>
): boolean {
  if (meldsNeeded === 0) {
    return firstNonZero(counts, startIdx) === -1 && wilds === 0;
  }
  const idx = firstNonZero(counts, startIdx);
  if (idx === -1) {
    return wilds === meldsNeeded * 3;
  }

  const key = `${wilds}|${meldsNeeded}|${counts.slice(idx).join(',')}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  let ok = false;

  // 1. 刻子
  const takeTriplet = Math.min(3, counts[idx]);
  const wildForTriplet = 3 - takeTriplet;
  if (wilds >= wildForTriplet) {
    counts[idx] -= takeTriplet;
    if (canFormMeldsFast(counts, wilds - wildForTriplet, meldsNeeded - 1, idx, memo)) {
      ok = true;
    }
    counts[idx] += takeTriplet;
  }

  // 2. 顺子
  if (!ok && idx < 27) {
    const pos = idx % 9;
    if (pos <= 6) {
      const u0 = counts[idx] > 0 ? 1 : 0;
      const u1 = counts[idx + 1] > 0 ? 1 : 0;
      const u2 = counts[idx + 2] > 0 ? 1 : 0;
      const wNeed = 3 - (u0 + u1 + u2);
      if (wilds >= wNeed) {
        counts[idx] -= u0;
        counts[idx + 1] -= u1;
        counts[idx + 2] -= u2;
        if (canFormMeldsFast(counts, wilds - wNeed, meldsNeeded - 1, idx, memo)) {
          ok = true;
        }
        counts[idx] += u0;
        counts[idx + 1] += u1;
        counts[idx + 2] += u2;
      }
    }
    if (!ok && pos >= 1 && pos <= 7 && wilds >= 1 && counts[idx - 1] === 0) {
      const u1 = counts[idx] > 0 ? 1 : 0;
      const u2 = counts[idx + 1] > 0 ? 1 : 0;
      const wNeed = 3 - (u1 + u2);
      if (wilds >= wNeed) {
        counts[idx] -= u1;
        counts[idx + 1] -= u2;
        if (canFormMeldsFast(counts, wilds - wNeed, meldsNeeded - 1, idx, memo)) {
          ok = true;
        }
        counts[idx] += u1;
        counts[idx + 1] += u2;
      }
    }
  }

  memo.set(key, ok);
  return ok;
}

export function canWinSevenPairsFast(counts: number[], wilds: number): boolean {
  let total = wilds;
  let singles = 0;
  for (let i = 0; i < KIND_COUNT; i++) {
    total += counts[i];
    if (counts[i] % 2 === 1) singles++;
  }
  if (total !== 14) return false;
  return wilds >= singles && (wilds - singles) % 2 === 0;
}

export function canWinStandardFast(
  counts: number[],
  wilds: number,
  meldsNeeded = 4
): boolean {
  const expectedTotal = meldsNeeded * 3 + 2;
  let total = wilds;
  for (let i = 0; i < KIND_COUNT; i++) total += counts[i];
  if (total !== expectedTotal) return false;

  const memo = new Map<string, boolean>();

  for (let i = 0; i < KIND_COUNT; i++) {
    if (counts[i] === 0) continue;
    const take = Math.min(2, counts[i]);
    const wNeed = 2 - take;
    if (wilds < wNeed) continue;
    counts[i] -= take;
    const ok = canFormMeldsFast(counts, wilds - wNeed, meldsNeeded, 0, memo);
    counts[i] += take;
    if (ok) return true;
  }

  if (wilds >= 2) {
    if (canFormMeldsFast(counts, wilds - 2, meldsNeeded, 0, memo)) return true;
  }

  return false;
}

export function canWinFast(counts: number[], wilds: number, openMeldCount = 0): boolean {
  const meldsNeeded = Math.max(0, 4 - openMeldCount);
  if (openMeldCount === 0 && canWinSevenPairsFast(counts, wilds)) return true;
  return canWinStandardFast(counts, wilds, meldsNeeded);
}

export function canWinWithTile(
  closedTiles: readonly Tile[],
  extraTile: Tile,
  openMelds: readonly OpenMeld[] = []
): boolean {
  const { counts, wildCount } = splitCountsAndWilds([...closedTiles, extraTile]);
  return canWinFast(counts, wildCount, openMelds.length);
}

export function canWinClosed(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = []
): boolean {
  const { counts, wildCount } = splitCountsAndWilds(closedTiles);
  return canWinFast(counts, wildCount, openMelds.length);
}

/**
 * 等待摸牌/荣和阶段（暗牌数量为 13 - 3 * openMelds.length）时，返回所有能胡的牌种 0..33
 */
export function getWaitingKinds(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = []
): number[] {
  const meldsNeeded = 4 - openMelds.length;
  const expected = meldsNeeded * 3 + 1;
  if (closedTiles.length !== expected) return [];

  const { counts, wildCount } = splitCountsAndWilds(closedTiles);
  const waits: number[] = [];
  for (let w = 0; w < KIND_COUNT; w++) {
    counts[w] += 1;
    if (canWinFast(counts, wildCount, openMelds.length)) {
      waits.push(w);
    }
    counts[w] -= 1;
  }
  return waits;
}

interface RawMeld {
  type: 'sequence' | 'triplet' | 'pair';
  kinds: number[];
  baseKind: number;
  isWildPair?: boolean;
}

function rawMeldSignature(melds: RawMeld[]): string {
  return melds
    .map((m) => `${m.type}:${m.baseKind}:${m.kinds.join(',')}`)
    .sort()
    .join('|');
}

function materializeMelds(hand: readonly Tile[], rawMelds: RawMeld[]): Meld[] {
  const buckets: Tile[][] = Array.from({ length: KIND_COUNT }, () => []);
  const wilds: Tile[] = [];
  for (const t of hand) {
    if (isSpecialWild(t)) wilds.push(t);
    else buckets[tileKindIndex(t.suit, t.value)].push(t);
  }
  const popTile = (kind: number): Tile => {
    if (kind === -1) return wilds.pop()!;
    return buckets[kind].pop() ?? wilds.pop()!;
  };
  return rawMelds.map((rm) => ({
    type: rm.type,
    baseKind: rm.baseKind,
    isWildPair: rm.isWildPair,
    tiles: rm.kinds.map(popTile),
    isOpen: false,
  }));
}

function openMeldsToMelds(openMelds: readonly OpenMeld[]): Meld[] {
  return openMelds.map((om) => ({
    type: om.type === 'chi' ? 'sequence' : 'triplet',
    baseKind: om.baseKind,
    tiles: om.tiles.slice(),
    isOpen: om.type !== 'ankan',
  }));
}

function collectSevenPairs(hand: readonly Tile[]): HandStructure | null {
  const { counts, wildCount } = splitCountsAndWilds(hand);
  if (!canWinSevenPairsFast(counts, wildCount)) return null;

  const raw: RawMeld[] = [];
  let wLeft = wildCount;
  for (let i = 0; i < KIND_COUNT; i++) {
    let c = counts[i];
    while (c >= 2) {
      raw.push({ type: 'pair', kinds: [i, i], baseKind: i });
      c -= 2;
    }
    if (c === 1) {
      raw.push({ type: 'pair', kinds: [i, -1], baseKind: i });
      wLeft -= 1;
    }
  }
  while (wLeft >= 2) {
    raw.push({ type: 'pair', kinds: [-1, -1], baseKind: -1, isWildPair: true });
    wLeft -= 2;
  }

  return {
    isWin: true,
    winType: 'seven_pairs',
    melds: materializeMelds(hand, raw),
    looseTiles: [],
  };
}

function collectStandardStructures(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = [],
  maxResults = 6
): HandStructure[] {
  const meldsNeeded = 4 - openMelds.length;
  if (meldsNeeded < 0) return [];
  const { counts, wildCount } = splitCountsAndWilds(closedTiles);
  const total = counts.reduce((a, b) => a + b, wildCount);
  if (total !== meldsNeeded * 3 + 2) return [];

  const results: HandStructure[] = [];
  const seen = new Set<string>();
  const path: RawMeld[] = [];
  const deadStates = new Set<string>();
  const convertedOpen = openMeldsToMelds(openMelds);

  const dfs = (c: number[], wilds: number, need: number, startIdx: number): number => {
    if (results.length >= maxResults) return 0;

    if (need === 0) {
      if (firstNonZero(c, startIdx) === -1 && wilds === 0) {
        const sig = rawMeldSignature(path);
        if (!seen.has(sig)) {
          seen.add(sig);
          results.push({
            isWin: true,
            winType: 'standard',
            melds: [...convertedOpen, ...materializeMelds(closedTiles, path)],
            looseTiles: [],
          });
          return 1;
        }
      }
      return 0;
    }

    const idx = firstNonZero(c, startIdx);
    if (idx === -1) {
      if (wilds === need * 3) {
        const added: RawMeld[] = [];
        for (let k = 0; k < need; k++) {
          added.push({ type: 'triplet', kinds: [-1, -1, -1], baseKind: -1 });
        }
        const full = [...path, ...added];
        const sig = rawMeldSignature(full);
        if (!seen.has(sig)) {
          seen.add(sig);
          results.push({
            isWin: true,
            winType: 'standard',
            melds: [...convertedOpen, ...materializeMelds(closedTiles, full)],
            looseTiles: [],
          });
          return 1;
        }
      }
      return 0;
    }

    const stateKey = `${wilds}|${need}|${c.slice(idx).join(',')}`;
    if (deadStates.has(stateKey)) return 0;

    let found = 0;

    // 刻子
    const takeTrip = Math.min(3, c[idx]);
    const wTrip = 3 - takeTrip;
    if (wilds >= wTrip) {
      c[idx] -= takeTrip;
      const kinds: number[] = [];
      for (let t = 0; t < takeTrip; t++) kinds.push(idx);
      for (let t = 0; t < wTrip; t++) kinds.push(-1);
      path.push({ type: 'triplet', kinds, baseKind: idx });
      found += dfs(c, wilds - wTrip, need - 1, idx);
      path.pop();
      c[idx] += takeTrip;
    }

    // 顺子
    if (results.length < maxResults && idx < 27) {
      const pos = idx % 9;
      if (pos <= 6) {
        const u0 = c[idx] > 0 ? 1 : 0;
        const u1 = c[idx + 1] > 0 ? 1 : 0;
        const u2 = c[idx + 2] > 0 ? 1 : 0;
        const wSeq = 3 - (u0 + u1 + u2);
        if (wilds >= wSeq) {
          c[idx] -= u0;
          c[idx + 1] -= u1;
          c[idx + 2] -= u2;
          path.push({
            type: 'sequence',
            kinds: [u0 ? idx : -1, u1 ? idx + 1 : -1, u2 ? idx + 2 : -1],
            baseKind: idx,
          });
          found += dfs(c, wilds - wSeq, need - 1, idx);
          path.pop();
          c[idx] += u0;
          c[idx + 1] += u1;
          c[idx + 2] += u2;
        }
      }
      if (results.length < maxResults && pos >= 1 && pos <= 7 && wilds >= 1 && c[idx - 1] === 0) {
        const u1 = c[idx] > 0 ? 1 : 0;
        const u2 = c[idx + 1] > 0 ? 1 : 0;
        const wSeq = 3 - (u1 + u2);
        if (wilds >= wSeq) {
          c[idx] -= u1;
          c[idx + 1] -= u2;
          path.push({
            type: 'sequence',
            kinds: [-1, u1 ? idx : -1, u2 ? idx + 1 : -1],
            baseKind: idx - 1,
          });
          found += dfs(c, wilds - wSeq, need - 1, idx);
          path.pop();
          c[idx] += u1;
          c[idx + 1] += u2;
        }
      }
    }

    if (found === 0 && results.length < maxResults) {
      deadStates.add(stateKey);
    }
    return found;
  };

  for (let i = 0; i < KIND_COUNT && results.length < maxResults; i++) {
    if (counts[i] < 2) continue;
    counts[i] -= 2;
    path.push({ type: 'pair', kinds: [i, i], baseKind: i });
    dfs(counts, wildCount, meldsNeeded, 0);
    path.pop();
    counts[i] += 2;
  }

  if (wildCount >= 1) {
    for (let i = 0; i < KIND_COUNT && results.length < maxResults; i++) {
      if (counts[i] !== 1) continue;
      counts[i] -= 1;
      path.push({ type: 'pair', kinds: [i, -1], baseKind: i });
      dfs(counts, wildCount - 1, meldsNeeded, 0);
      path.pop();
      counts[i] += 1;
    }
  }

  if (wildCount >= 2 && results.length < maxResults) {
    path.push({ type: 'pair', kinds: [-1, -1], baseKind: -1, isWildPair: true });
    dfs(counts, wildCount - 2, meldsNeeded, 0);
    path.pop();
  }

  return results;
}

export function buildPartialStructure(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = []
): HandStructure {
  const buckets: Tile[][] = Array.from({ length: KIND_COUNT }, () => []);
  const wilds: Tile[] = [];
  for (const t of closedTiles) {
    if (isSpecialWild(t)) wilds.push(t);
    else buckets[tileKindIndex(t.suit, t.value)].push(t);
  }

  const melds: Meld[] = openMeldsToMelds(openMelds);

  for (let i = 0; i < KIND_COUNT; i++) {
    while (buckets[i].length >= 3) {
      melds.push({
        type: 'triplet',
        tiles: [buckets[i].pop()!, buckets[i].pop()!, buckets[i].pop()!],
        baseKind: i,
        isOpen: false,
      });
    }
  }

  for (let s = 0; s < 3; s++) {
    const base = s * 9;
    for (let v = 0; v <= 6; v++) {
      while (
        buckets[base + v].length > 0 &&
        buckets[base + v + 1].length > 0 &&
        buckets[base + v + 2].length > 0
      ) {
        melds.push({
          type: 'sequence',
          tiles: [
            buckets[base + v].pop()!,
            buckets[base + v + 1].pop()!,
            buckets[base + v + 2].pop()!,
          ],
          baseKind: base + v,
          isOpen: false,
        });
      }
    }
  }

  for (let i = 0; i < KIND_COUNT; i++) {
    while (buckets[i].length >= 2) {
      melds.push({
        type: 'pair',
        tiles: [buckets[i].pop()!, buckets[i].pop()!],
        baseKind: i,
        isOpen: false,
      });
    }
  }

  const looseTiles: Tile[] = [];
  for (let i = 0; i < KIND_COUNT; i++) {
    while (buckets[i].length > 0) {
      const tile = buckets[i].pop()!;
      if (wilds.length > 0 && melds.length < 5) {
        melds.push({
          type: 'pair',
          tiles: [tile, wilds.pop()!],
          baseKind: i,
          isOpen: false,
        });
      } else {
        looseTiles.push(tile);
      }
    }
  }
  while (wilds.length > 0) {
    looseTiles.push(wilds.pop()!);
  }

  return {
    isWin: false,
    winType: 'none',
    melds,
    looseTiles,
  };
}

export function evaluateAllWinStructures(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = []
): HandStructure[] {
  const candidates: HandStructure[] = [];
  if (openMelds.length === 0) {
    const seven = collectSevenPairs(closedTiles);
    if (seven) candidates.push(seven);
  }
  const std = collectStandardStructures(closedTiles, openMelds, 6);
  candidates.push(...std);
  return candidates;
}

export function evaluateHandStructure(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = []
): HandStructure {
  const wins = evaluateAllWinStructures(closedTiles, openMelds);
  if (wins.length > 0) {
    const std = wins.find((w) => w.winType === 'standard');
    return std ?? wins[0];
  }
  return buildPartialStructure(closedTiles, openMelds);
}

/**
 * 摸牌后/吃碰后（暗牌数为 14 - 3 * openMelds.length）分析打掉哪张暗牌可以听哪些牌。
 * 若传入 visibleCounts（长度34，含牌河/可见副露/自己手牌已见枚数），会自动扣减绝张并优先按真实剩余张数排序。
 */
export function analyzeTenpai(
  closedTiles: readonly Tile[],
  openMelds: readonly OpenMeld[] = [],
  visibleCounts?: readonly number[]
): TenpaiAnalysis {
  const meldsNeeded = Math.max(0, 4 - openMelds.length);
  const expectedFull = meldsNeeded * 3 + 2;
  const { counts, wildCount } = splitCountsAndWilds(closedTiles);
  const total = counts.reduce((a, b) => a + b, wildCount);

  if (total === expectedFull && canWinFast(counts, wildCount, openMelds.length)) {
    return {
      isWin: true,
      discardRecommendations: [],
      readyProgress: '已成胡牌！',
    };
  }

  if (total !== expectedFull) {
    const waits = getWaitingKinds(closedTiles, openMelds);
    if (waits.length > 0) {
      const liveCount = visibleCounts
        ? waits.reduce((acc, w) => acc + Math.max(0, 4 - (visibleCounts[w] ?? 0)), 0)
        : undefined;
      return {
        isWin: false,
        discardRecommendations: [],
        readyProgress:
          liveCount !== undefined
            ? `听牌中（${waits.length} 种 / 剩 ${liveCount} 张）`
            : `听牌中（共 ${waits.length} 种进张）`,
      };
    }
    const partial = buildPartialStructure(closedTiles, openMelds);
    const completeMelds = partial.melds.filter((m) => m.type !== 'pair').length;
    const pairs = partial.melds.filter((m) => m.type === 'pair').length;
    return {
      isWin: false,
      discardRecommendations: [],
      readyProgress: `已有 ${completeMelds} 面子 · ${pairs} 对子`,
    };
  }

  const recommendations: TenpaiAnalysis['discardRecommendations'] = [];
  const seenKind = new Set<number>();

  for (const tile of closedTiles) {
    if (isSpecialWild(tile)) continue;
    const kind = tileKindIndex(tile.suit, tile.value);
    if (seenKind.has(kind)) continue;
    seenKind.add(kind);

    counts[kind] -= 1;
    const waits: number[] = [];
    for (let w = 0; w < KIND_COUNT; w++) {
      counts[w] += 1;
      if (canWinFast(counts, wildCount, openMelds.length)) {
        waits.push(w);
      }
      counts[w] -= 1;
    }
    counts[kind] += 1;

    if (waits.length > 0) {
      let remainingCounts: Record<number, number> | undefined;
      let totalRemaining: number | undefined;
      if (visibleCounts) {
        remainingCounts = {};
        totalRemaining = 0;
        for (const w of waits) {
          const rem = Math.max(0, 4 - (visibleCounts[w] ?? 0));
          remainingCounts[w] = rem;
          totalRemaining += rem;
        }
      }
      recommendations.push({
        tileId: tile.id,
        discardKind: kind,
        waits,
        waitCount: waits.length,
        remainingCounts,
        totalRemaining,
      });
    }
  }

  recommendations.sort((a, b) => {
    if (a.totalRemaining !== undefined && b.totalRemaining !== undefined) {
      if (b.totalRemaining !== a.totalRemaining) return b.totalRemaining - a.totalRemaining;
    }
    return b.waitCount - a.waitCount;
  });

  if (recommendations.length > 0) {
    return {
      isWin: false,
      discardRecommendations: recommendations,
      readyProgress: `打听中（${recommendations.length} 种切法可听牌）`,
    };
  }

  const partial = buildPartialStructure(closedTiles, openMelds);
  const completeMelds = partial.melds.filter((m) => m.type !== 'pair').length;
  const pairs = partial.melds.filter((m) => m.type === 'pair').length;
  return {
    isWin: false,
    discardRecommendations: [],
    readyProgress: `已有 ${completeMelds} 面子 · ${pairs} 对子`,
  };
}
