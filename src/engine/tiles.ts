import type { Suit, Tile, TileMaterial } from './types';

export const SUIT_ORDER: Record<Suit, number> = {
  m: 0,
  p: 1,
  s: 2,
  z: 3,
};

export const SUIT_NAMES: Record<Suit, string> = {
  m: '万',
  p: '筒',
  s: '条',
  z: '字',
};

const NUM_CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR_CN = ['', '东风', '南风', '西风', '北风', '红中', '发财', '白板'];

export const MATERIAL_META: Record<
  TileMaterial,
  { name: string; shortTag: string; desc: string; color: string }
> = {
  normal: { name: '素牌', shortTag: '', desc: '普通牌面，无额外特效', color: '#94a3b8' },
  red: { name: '赤宝牌', shortTag: '赤', desc: '+30 底分，+4 倍率', color: '#ef4444' },
  gold: { name: '黄金牌', shortTag: '金', desc: '+25 底分，结算 +$3 金币', color: '#f59e0b' },
  glass: { name: '玻璃牌', shortTag: '璃', desc: '×1.6 倍率，结算 25% 概率碎裂', color: '#38bdf8' },
  steel: { name: '钢铁牌', shortTag: '钢', desc: '×1.3 倍率，稳健坚固', color: '#94a3b8' },
  wild: { name: '百搭赖子', shortTag: '赖', desc: '可充当任意花色与点数参与胡牌', color: '#e879f9' },
};

let tileIdCounter = 1;

export function makeTileId(prefix = 't'): string {
  return `${prefix}_${tileIdCounter++}_${Math.random().toString(36).slice(2, 6)}`;
}

export function tileKindIndex(suit: Suit, value: number): number {
  if (suit === 'm') return value - 1; // 0..8
  if (suit === 'p') return 9 + value - 1; // 9..17
  if (suit === 's') return 18 + value - 1; // 18..26
  return 27 + value - 1; // 27..33
}

export function indexToSuitValue(idx: number): { suit: Suit; value: number } {
  if (idx < 9) return { suit: 'm', value: idx + 1 };
  if (idx < 18) return { suit: 'p', value: idx - 9 + 1 };
  if (idx < 27) return { suit: 's', value: idx - 18 + 1 };
  return { suit: 'z', value: idx - 27 + 1 };
}

export function kindLabel(idx: number): string {
  const { suit, value } = indexToSuitValue(idx);
  if (suit === 'z') return HONOR_CN[value] ?? `字${value}`;
  return `${NUM_CN[value]}${SUIT_NAMES[suit]}`;
}

export function tileLabel(tile: Tile): string {
  if (tile.material === 'wild') return '百搭赖子';
  if (tile.suit === 'z') return HONOR_CN[tile.value] ?? `字${tile.value}`;
  return `${NUM_CN[tile.value]}${SUIT_NAMES[tile.suit]}`;
}

export function tileBaseChips(tile: Tile): number {
  if (tile.material === 'wild') return 30;
  if (tile.suit === 'z') {
    // 三元牌略高
    return tile.value >= 5 ? 18 : 15;
  }
  return 10 + tile.value;
}

export function makeTile(suit: Suit, value: number, material: TileMaterial = 'normal'): Tile {
  return {
    id: makeTileId(),
    suit,
    value,
    material,
    locked: false,
  };
}

export function cloneTile(tile: Tile): Tile {
  return { ...tile };
}

export function shuffle<T>(arr: readonly T[], rng: () => number = Math.random): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return tiles.slice().sort((a, b) => {
    const aw = a.material === 'wild' ? 1 : 0;
    const bw = b.material === 'wild' ? 1 : 0;
    if (aw !== bw) return aw - bw;
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    }
    if (a.value !== b.value) return a.value - b.value;
    if (a.material !== b.material) return a.material.localeCompare(b.material);
    return a.id.localeCompare(b.id);
  });
}

/**
 * 创建初始 136 张标准牌库（34 种 × 4 张）
 * 开局福利：三花色各 1 张「五」预设为赤宝牌，随机 1 张预设为百搭赖子，
 * 让第一局立刻能体验到特殊材质联动与赖子控牌爽感。
 */
export function createStarterDeck(rng: () => number = Math.random): Tile[] {
  const deck: Tile[] = [];
  const suits: Suit[] = ['m', 'p', 's'];

  for (const suit of suits) {
    for (let v = 1; v <= 9; v++) {
      for (let c = 0; c < 4; c++) {
        const material: TileMaterial = v === 5 && c === 0 ? 'red' : 'normal';
        deck.push(makeTile(suit, v, material));
      }
    }
  }

  for (let v = 1; v <= 7; v++) {
    for (let c = 0; c < 4; c++) {
      deck.push(makeTile('z', v, 'normal'));
    }
  }

  // 随机选 1 张普通数牌升级为初始百搭赖子
  const normalCandidates = deck.filter((t) => t.material === 'normal' && t.suit !== 'z');
  if (normalCandidates.length > 0) {
    const picked = normalCandidates[Math.floor(rng() * normalCandidates.length)];
    picked.material = 'wild';
  }

  return deck;
}

/**
 * 从牌面字符串构造测试/对手手牌，如 "123m 456p 789s 111z 55m"
 * 可在单张后附加材质后缀: R(red) G(gold) L(glass) S(steel) W(wild)
 */
export function parseHandNotation(notation: string): Tile[] {
  const tiles: Tile[] = [];
  const groups = notation.trim().split(/\s+/);
  for (const g of groups) {
    if (!g) continue;
    if (g.toUpperCase() === 'W' || g.toUpperCase() === 'WILD') {
      tiles.push(makeTile('z', 5, 'wild'));
      continue;
    }
    const suitMatch = g.match(/([mpsz])/);
    if (!suitMatch) continue;
    const suit = suitMatch[1] as Suit;
    let i = 0;
    while (i < g.length) {
      const ch = g[i];
      if (ch >= '1' && ch <= '9') {
        const value = Number(ch);
        let material: TileMaterial = 'normal';
        const next = g[i + 1];
        if (next === 'R') {
          material = 'red';
          i++;
        } else if (next === 'G') {
          material = 'gold';
          i++;
        } else if (next === 'L') {
          material = 'glass';
          i++;
        } else if (next === 'S') {
          material = 'steel';
          i++;
        } else if (next === 'W') {
          material = 'wild';
          i++;
        }
        tiles.push(makeTile(suit, value, material));
      }
      i++;
    }
  }
  return sortTiles(tiles);
}
