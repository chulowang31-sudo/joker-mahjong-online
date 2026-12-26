import type { GameComplexity, TileMaterial } from './types';

export interface ComplexityPreset {
  id: GameComplexity;
  name: string;
  subtitle: string;
  badge: string;
  icon: string;
  summaryTags: string[];
  maxHands: number;
  maxTalismans: number;
  initialGold: number;
  baseSwapSkills: number;
  swapFreeAll: boolean;
  enableTargetedSwap: boolean;
  enableShopMods: boolean;
  enableShopScrolls: boolean;
  shopTalismanSlots: number;
  wallMaterials: {
    redFives: boolean;
    wild: number;
    gold: number;
    steel: number;
    glass: number;
  };
  activeMaterials: TileMaterial[];
  talismanPoolIds: string[];
  softCapStart: number;
  hardCap: number;
}

export const LITE_TALISMAN_IDS: string[] = [
  'joker_classic',
  'bamboo_master',
  'coin_collector',
  'ten_thousand_wealth',
  'sequence_wind',
  'furo_bandit',
  'tsumo_god',
  'ron_hunter',
];

export const STANDARD_TALISMAN_IDS: string[] = [
  'joker_classic',
  'bamboo_master',
  'coin_collector',
  'ten_thousand_wealth',
  'pair_dancer',
  'sequence_wind',
  'furo_bandit',
  'golden_abacus',
  'menzen_master',
  'ron_hunter',
  'tsumo_god',
  'iron_fortress',
  'honor_emperor',
  'red_dragon_soul',
  'glass_prism',
  'steel_resonance',
  'flush_monarch',
  'wild_alchemist',
  'aegis_shield',
  'comeback_dice',
];

export const FULL_TALISMAN_IDS: string[] = [
  ...STANDARD_TALISMAN_IDS,
  'blueprint_mirror',
  'lucky_gambler',
  'mid_tile_king',
  'terminal_crusher',
  'underdog_comeback',
  'rich_tycoon',
];

export const COMPLEXITY_PRESETS: Record<GameComplexity, ComplexityPreset> = {
  lite: {
    id: 'lite',
    name: '轻度 · 戴夫酒馆',
    subtitle: '像《潜水员戴夫》里的迷你小丑牌：少而直观、零负担上手',
    badge: '新手首选',
    icon: '🍺',
    summaryTags: ['8 直观护身符 · 3 槽位', '仅赤宝 + 赖子（无碎牌）', '极简护身符商店', '每局 2 次免费换牌'],
    maxHands: 4,
    maxTalismans: 3,
    initialGold: 8,
    baseSwapSkills: 2,
    swapFreeAll: true,
    enableTargetedSwap: false,
    enableShopMods: false,
    enableShopScrolls: false,
    shopTalismanSlots: 3,
    wallMaterials: { redFives: true, wild: 2, gold: 0, steel: 0, glass: 0 },
    activeMaterials: ['red', 'wild'],
    talismanPoolIds: LITE_TALISMAN_IDS,
    softCapStart: 12000,
    hardCap: 24000,
  },
  standard: {
    id: 'standard',
    name: '标准 · 经典小丑',
    subtitle: '正统四人东风战 + 完整 5 材质与商店构筑，三轮 AI 实测平衡',
    badge: '平衡推荐',
    icon: '🃏',
    summaryTags: ['20 经典护身符（含防爆护盾）· 5 槽', '全 5 种特殊材质', '注魔契约 + 番型秘籍', '首定向换花色仅 $1'],
    maxHands: 4,
    maxTalismans: 5,
    initialGold: 8,
    baseSwapSkills: 2,
    swapFreeAll: false,
    enableTargetedSwap: true,
    enableShopMods: true,
    enableShopScrolls: true,
    shopTalismanSlots: 3,
    wallMaterials: { redFives: true, wild: 3, gold: 3, steel: 3, glass: 3 },
    activeMaterials: ['red', 'gold', 'glass', 'steel', 'wild'],
    talismanPoolIds: STANDARD_TALISMAN_IDS,
    softCapStart: 12000,
    hardCap: 24000,
  },
  full: {
    id: 'full',
    name: '狂欢 · 完整小丑牌',
    subtitle: '致敬完整版 Balatro：大牌池、蓝图复制神卡、半庄 8 局满编狂欢',
    badge: '深度构筑',
    icon: '🔥',
    summaryTags: ['26 护身符（含蓝图复制/护盾）· 6 槽', '满山高密特效材质', '半庄 8 局（东南场）', '4 符豪华商店 · 36k 封顶'],
    maxHands: 8,
    maxTalismans: 6,
    initialGold: 10,
    baseSwapSkills: 3,
    swapFreeAll: false,
    enableTargetedSwap: true,
    enableShopMods: true,
    enableShopScrolls: true,
    shopTalismanSlots: 4,
    wallMaterials: { redFives: true, wild: 4, gold: 5, steel: 5, glass: 5 },
    activeMaterials: ['red', 'gold', 'glass', 'steel', 'wild'],
    talismanPoolIds: FULL_TALISMAN_IDS,
    softCapStart: 18000,
    hardCap: 36000,
  },
};

export const COMPLEXITY_ORDER: GameComplexity[] = ['lite', 'standard', 'full'];

export function getComplexityPreset(complexity?: GameComplexity): ComplexityPreset {
  return COMPLEXITY_PRESETS[complexity ?? 'standard'] ?? COMPLEXITY_PRESETS.standard;
}

export function formatHandTitle(handNumber: number): string {
  if (handNumber <= 4) return `东 ${handNumber} 局`;
  return `南 ${handNumber - 4} 局`;
}
