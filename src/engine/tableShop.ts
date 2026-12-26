import type { GameComplexity, TableModDef, TableShopItem, YakuId } from './types';
import { getComplexityPreset } from './complexity';
import { TALISMAN_CATALOG } from './talismans';
import { UPGRADABLE_YAKU_IDS, YAKU_CATALOG } from './scoring';
import { shuffle } from './tiles';

export const TABLE_MOD_CATALOG: TableModDef[] = [
  {
    id: 'inject_wild',
    name: '赖子涌泉',
    icon: '🃏',
    price: 7,
    desc: '之后每局向公共牌山额外注入 2 张【百搭赖子】',
  },
  {
    id: 'start_wild_blessing',
    name: '起手赖子契约',
    icon: '🌟',
    price: 12,
    desc: '仅限你本人（不占槽位）：之后每局起手必带 1 张【百搭赖子】',
  },
  {
    id: 'inject_red',
    name: '赤宝扩编',
    icon: '♦️',
    price: 5,
    desc: '之后每局牌山额外将 4 张随机牌染为【赤宝牌】',
  },
  {
    id: 'inject_gold',
    name: '黄金牌雨',
    icon: '✨',
    price: 5,
    desc: '之后每局牌山额外将 5 张随机牌镀为【黄金牌】',
  },
  {
    id: 'inject_glass',
    name: '琉璃风暴',
    icon: '💠',
    price: 6,
    desc: '之后每局牌山额外将 5 张随机牌化为【玻璃牌】',
  },
  {
    id: 'extra_swap_skill',
    name: '千手秘术',
    icon: '⚡',
    price: 6,
    desc: '仅限你本人：每局「偷天换日」免费次数与总次数永久 +1',
  },
];

let shopSeq = 1;

export function generateTableShopItems(
  ownedTalismanIds: readonly string[],
  handNumber: number,
  hasStartWildBlessing: boolean,
  rng: () => number = Math.random,
  complexity: GameComplexity = 'standard'
): TableShopItem[] {
  const preset = getComplexityPreset(complexity);
  const allowedPool = new Set(preset.talismanPoolIds);
  const items: TableShopItem[] = [];
  const ownedSet = new Set(ownedTalismanIds);

  // 1. 按当前复杂度牌池与货架槽位数生成护身符（轻度/标准 3 个，狂欢 4 个）
  const available = TALISMAN_CATALOG.filter((t) => allowedPool.has(t.id) && !ownedSet.has(t.id));
  const weighted: typeof available = [];
  for (const t of available) {
    let w = 3;
    if (t.rarity === 'rare') w = handNumber >= 2 ? 3 : 2;
    if (t.rarity === 'legendary') w = handNumber >= 2 ? 2 : 1;
    for (let i = 0; i < w; i++) weighted.push(t);
  }
  const pickedTal = new Set<string>();
  for (const t of shuffle(weighted, rng)) {
    if (pickedTal.has(t.id)) continue;
    pickedTal.add(t.id);
    items.push({
      id: `ttal_${shopSeq++}`,
      kind: 'talisman',
      price: t.price,
      purchased: false,
      talisman: t,
    });
    if (pickedTal.size >= preset.shopTalismanSlots) break;
  }

  // 2. 牌山注魔/私有契约（轻度模式关闭，零复杂概念干扰）
  if (preset.enableShopMods) {
    const modPool = TABLE_MOD_CATALOG.filter(
      (m) => !(m.id === 'start_wild_blessing' && hasStartWildBlessing)
    );
    for (const mod of shuffle(modPool, rng).slice(0, 2)) {
      items.push({
        id: `tmod_${shopSeq++}`,
        kind: 'mod',
        price: mod.price,
        purchased: false,
        mod,
      });
    }
  }

  // 3. 番型升级秘籍（轻度模式关闭）
  if (preset.enableShopScrolls) {
    for (const yakuId of shuffle(UPGRADABLE_YAKU_IDS, rng).slice(0, 2) as YakuId[]) {
      const def = YAKU_CATALOG[yakuId];
      items.push({
        id: `tscr_${shopSeq++}`,
        kind: 'scroll',
        price: 4,
        purchased: false,
        yakuId,
        name: `${def.name}秘籍`,
        desc: `${def.name} Lv.+1（+${def.levelChips} 底分，+${def.levelMult} 倍率）`,
      });
    }
  }

  return items;
}
