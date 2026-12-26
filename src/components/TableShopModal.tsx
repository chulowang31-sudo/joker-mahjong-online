import React from 'react';
import { ArrowRight, Coins, RefreshCw, Sparkles } from 'lucide-react';
import type { MahjongTableState, SeatState, TableShopItem } from '../engine/types';
import { formatHandTitle, getComplexityPreset } from '../engine/complexity';
import { TalismanBar } from './TalismanBar';

function getShopSynergyHint(item: TableShopItem, shopper: SeatState): string | null {
  const owned = new Set(shopper.talismans.map((t) => t.id));
  const isBehind = shopper.points < 22000;

  if (item.kind === 'talisman') {
    const id = item.talisman.id;
    if (id === 'blueprint_mirror' && shopper.talismans.length > 0) {
      return '摆核心符左侧触发双倍！';
    }
    if (id === 'wild_alchemist' && shopper.startWildBlessing) {
      return '配起手赖子契约必吃 ×1.55！';
    }
    if (id === 'terminal_crusher' && owned.has('honor_emperor')) {
      return '与【字牌帝君】双乘区叠爆！';
    }
    if (id === 'honor_emperor' && owned.has('terminal_crusher')) {
      return '与【幺九重炮】字牌共振！';
    }
    if ((id === 'aegis_shield' || id === 'comeback_dice' || id === 'underdog_comeback') && isBehind) {
      return '逆风保命 / 反杀神卡！';
    }
    if (id === 'flush_monarch' && (owned.has('bamboo_master') || owned.has('coin_collector') || owned.has('ten_thousand_wealth'))) {
      return '与单花色护身符绝配！';
    }
    if (id === 'iron_fortress' && owned.has('furo_bandit')) {
      return '吃碰刻子流双核强化！';
    }
    if (id === 'rich_tycoon' && (shopper.gold >= 10 || owned.has('golden_abacus'))) {
      return '吃满当前金币雪球！';
    }
    return null;
  }

  if (item.kind === 'mod') {
    if (item.mod.id === 'start_wild_blessing' && owned.has('wild_alchemist')) {
      return '与【百搭炼金师】起手联动！';
    }
    if (item.mod.id === 'inject_glass' && owned.has('glass_prism')) {
      return '与【琉璃棱镜】暴击联动！';
    }
    if (item.mod.id === 'inject_gold' && (owned.has('rich_tycoon') || owned.has('golden_abacus'))) {
      return '与经济护身符联动！';
    }
    return null;
  }

  if (item.kind === 'scroll') {
    if (item.yakuId === 'all_sequences' && owned.has('sequence_wind')) return '与【顺风镖局】绝配！';
    if (item.yakuId === 'all_triplets' && owned.has('iron_fortress')) return '与【刻子重锤】绝配！';
    if (item.yakuId === 'seven_pairs' && owned.has('pair_dancer')) return '与【成双舞姬】绝配！';
    if ((item.yakuId === 'half_flush' || item.yakuId === 'full_flush') && owned.has('flush_monarch')) {
      return '与【一色霸主】绝配！';
    }
    if (item.yakuId === 'menzen_tsumo' && (owned.has('menzen_master') || owned.has('tsumo_god'))) {
      return '与门清/自摸核绝配！';
    }
    return null;
  }

  return null;
}

interface TableShopModalProps {
  state: MahjongTableState;
  waitingReady?: boolean;
  waitingLabel?: string;
  onBuy: (itemId: string) => void;
  onReroll: () => void;
  onSellTalisman: (id: string) => void;
  onNextHand: () => void;
}

function getShopConflictHint(item: TableShopItem, shopper: SeatState): string | null {
  const owned = new Set(shopper.talismans.map((t) => t.id));
  if (item.kind === 'talisman') {
    const id = item.talisman.id;
    if (id === 'furo_bandit' && (owned.has('menzen_master') || owned.has('pair_dancer'))) {
      return '吃碰会破【门清/七对】，与已有流派冲突！';
    }
    if ((id === 'menzen_master' || id === 'pair_dancer') && owned.has('furo_bandit')) {
      return '与【副露霸王】思路冲突（吃碰即破门清/七对）';
    }
    if (id === 'mid_tile_king' && (owned.has('terminal_crusher') || owned.has('honor_emperor'))) {
      return '中张 4/5/6 与【幺九/字牌】抢牌位！';
    }
    if ((id === 'terminal_crusher' || id === 'honor_emperor') && owned.has('mid_tile_king')) {
      return '幺九字牌与【中张宗师】方向相反！';
    }
    if (id === 'iron_fortress' && owned.has('sequence_wind')) {
      return '刻子与【顺风镖局】顺子流互相挤占面子！';
    }
    if (id === 'sequence_wind' && owned.has('iron_fortress')) {
      return '顺子与【刻子重锤】刻子流方向拧巴！';
    }
  }
  if (item.kind === 'scroll') {
    if (item.yakuId === 'all_sequences' && owned.has('iron_fortress')) return '与【刻子重锤】刻子流冲突！';
    if (item.yakuId === 'all_triplets' && owned.has('sequence_wind')) return '与【顺风镖局】顺子流冲突！';
    if (item.yakuId === 'tanyao' && (owned.has('terminal_crusher') || owned.has('honor_emperor'))) {
      return '断幺九禁幺九字牌，与现有字牌/幺九符冲突！';
    }
  }
  return null;
}

function getInterestLossAfterBuy(gold: number, price: number): number {
  const before = Math.min(5, Math.floor(Math.max(0, gold) / 5));
  const after = Math.min(5, Math.floor(Math.max(0, gold - price) / 5));
  return Math.max(0, before - after);
}

const RARITY_TEXT = {
  common: '常见',
  rare: '稀有',
  legendary: '传说',
};

export const TableShopModal: React.FC<TableShopModalProps> = ({
  state,
  waitingReady = false,
  waitingLabel,
  onBuy,
  onReroll,
  onSellTalisman,
  onNextHand,
}) => {
  const shopper = state.seats[state.shopSeat];
  const preset = getComplexityPreset(state.complexity);
  const talItems = state.shopItems.filter((i) => i.kind === 'talisman');
  const modItems = state.shopItems.filter((i) => i.kind === 'mod');
  const scrollItems = state.shopItems.filter((i) => i.kind === 'scroll');
  const hasNextShopper = state.humanShopQueue.length > 0;
  const nextShopperName = hasNextShopper ? state.seats[state.humanShopQueue[0]].name : '';
  const remainingHands = Math.max(1, state.maxHands - state.handNumber);

  return (
    <div className="modal-backdrop">
      <div className="shop-panel">
        <div className="shop-top">
          <div>
            <h2>
              <Sparkles size={20} /> 神秘雀摊 · {shopper.avatar} {shopper.name} 选购中
            </h2>
            <p className="shop-subtitle">
              {preset.enableShopMods
                ? `【${preset.name}】购买护身符、牌山注魔或升级番型；AI 也会用各自金币同步选购`
                : `【${preset.name}】极简商店：只需挑选 1~2 张喜欢的直观小丑护身符，轻松强化牌局！`}
            </p>
          </div>
          <div className="shop-wallet-col">
            <div className="shop-wallet">
              <Coins size={18} /> ${shopper.gold}
            </div>
            <div className="shop-interest-tip">
              利息 +${Math.min(5, Math.floor(Math.max(0, shopper.gold) / 5))}/局（每满 $5 +$1）
            </div>
          </div>
        </div>

        <div className="shop-owned-row">
          <div className="shop-owned-head">
            <span className="section-label">
              {shopper.name} 的护身符（{shopper.talismans.length}/{state.maxTalismans}，从左到右触发，蓝图请摆核心卡左侧）
            </span>
            <div className="active-mods-row">
              {shopper.startWildBlessing && <span className="mod-chip">我的契约：起手赖子</span>}
              <span className="mod-chip">
                {preset.swapFreeAll
                  ? `全免费换牌 ${preset.baseSwapSkills} 次/局`
                  : `免费换牌 ${1 + (shopper.freeSwapBonus ?? 0)} 次/局`}
              </span>
              {state.tableMods.extraWilds > 0 && <span className="mod-chip">牌山+{state.tableMods.extraWilds} 赖子</span>}
              {state.tableMods.extraRed > 0 && <span className="mod-chip">牌山+{state.tableMods.extraRed} 赤宝</span>}
              {state.tableMods.extraGold > 0 && <span className="mod-chip">牌山+{state.tableMods.extraGold} 黄金</span>}
              {state.tableMods.extraGlass > 0 && <span className="mod-chip">牌山+{state.tableMods.extraGlass} 玻璃</span>}
            </div>
          </div>
          <TalismanBar
            talismans={shopper.talismans}
            maxSlots={state.maxTalismans}
            allowSell
            onSell={onSellTalisman}
            compact
          />
        </div>

        <div className="shop-shelves">
          <div className="shelf-group">
            <div className="section-label">
              小丑护身符（当前牌池 {preset.talismanPoolIds.length} 种）
            </div>
            <div className={`shelf-grid ${talItems.length >= 4 ? 'cols-4' : 'cols-3'}`}>
              {talItems.map((item) => {
                if (item.kind !== 'talisman') return null;
                const t = item.talisman;
                const full = shopper.talismans.length >= state.maxTalismans;
                const canBuy = !item.purchased && shopper.gold >= item.price && !full;
                const synergy = getShopSynergyHint(item, shopper);
                const conflict = getShopConflictHint(item, shopper);
                const interestLoss = getInterestLossAfterBuy(shopper.gold, item.price);
                return (
                  <div
                    key={item.id}
                    className={`shop-card rarity-${t.rarity} ${item.purchased ? 'is-sold' : ''} ${
                      conflict ? 'has-conflict' : synergy ? 'has-synergy' : ''
                    }`}
                  >
                    <div className="shop-card-top">
                      <span className="shop-card-icon">{t.icon}</span>
                      <span className={`rarity-pill rarity-${t.rarity}`}>{RARITY_TEXT[t.rarity]}</span>
                    </div>
                    {synergy && <div className="shop-synergy-pill">✨ {synergy}</div>}
                    {conflict && <div className="shop-conflict-pill">⚠️ {conflict}</div>}
                    <div className="shop-card-title">{t.name}</div>
                    <div className="shop-card-desc">{t.desc}</div>
                    {!item.purchased && (
                      <div className="shop-cost-meta">
                        <span>生效余 {remainingHands} 局</span>
                        {interestLoss > 0 && (
                          <span className="is-loss">掉 ${interestLoss} 息/局</span>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      className="shop-buy-btn"
                      disabled={!canBuy}
                      onClick={() => onBuy(item.id)}
                    >
                      {item.purchased ? '已售罄' : full ? '槽位已满' : `购买 $${item.price}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {(modItems.length > 0 || scrollItems.length > 0) && (
            <div className="shelf-bottom-split">
              <div className="shelf-group">
                <div className="section-label">牌山注魔与牌桌契约</div>
                <div className="shelf-grid cols-2">
                  {modItems.map((item) => {
                    if (item.kind !== 'mod') return null;
                    const m = item.mod;
                    const canBuy = !item.purchased && shopper.gold >= item.price;
                    const synergy = getShopSynergyHint(item, shopper);
                    const interestLoss = getInterestLossAfterBuy(shopper.gold, item.price);
                    return (
                      <div
                        key={item.id}
                        className={`shop-card kind-rune ${item.purchased ? 'is-sold' : ''} ${synergy ? 'has-synergy' : ''}`}
                      >
                        <div className="shop-card-top">
                          <span className="shop-card-icon">{m.icon}</span>
                          <span className="rarity-pill kind-rune">注魔</span>
                        </div>
                        {synergy && <div className="shop-synergy-pill">✨ {synergy}</div>}
                        <div className="shop-card-title">{m.name}</div>
                        <div className="shop-card-desc">{m.desc}</div>
                        {!item.purchased && (
                          <div className="shop-cost-meta">
                            <span>生效余 {remainingHands} 局</span>
                            {interestLoss > 0 && (
                              <span className="is-loss">掉 ${interestLoss} 息/局</span>
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          className="shop-buy-btn"
                          disabled={!canBuy}
                          onClick={() => onBuy(item.id)}
                        >
                          {item.purchased ? '已生效' : `购买 $${item.price}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="shelf-group">
                <div className="section-label">番型升级秘籍</div>
                <div className="shelf-grid cols-2">
                  {scrollItems.map((item) => {
                    if (item.kind !== 'scroll') return null;
                    const lv = state.yakuLevels[item.yakuId] ?? 1;
                    const canBuy = !item.purchased && shopper.gold >= item.price;
                    const synergy = getShopSynergyHint(item, shopper);
                    const conflict = getShopConflictHint(item, shopper);
                    const interestLoss = getInterestLossAfterBuy(shopper.gold, item.price);
                    return (
                      <div
                        key={item.id}
                        className={`shop-card kind-scroll ${item.purchased ? 'is-sold' : ''} ${
                          conflict ? 'has-conflict' : synergy ? 'has-synergy' : ''
                        }`}
                      >
                        <div className="shop-card-top">
                          <span className="shop-card-icon">📜</span>
                          <span className="rarity-pill kind-scroll">Lv.{lv}</span>
                        </div>
                        {synergy && <div className="shop-synergy-pill">✨ {synergy}</div>}
                        {conflict && <div className="shop-conflict-pill">⚠️ {conflict}</div>}
                        <div className="shop-card-title">{item.name}</div>
                        <div className="shop-card-desc">{item.desc}</div>
                        {!item.purchased && (
                          <div className="shop-cost-meta">
                            <span>生效余 {remainingHands} 局</span>
                            {interestLoss > 0 && (
                              <span className="is-loss">掉 ${interestLoss} 息/局</span>
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          className="shop-buy-btn"
                          disabled={!canBuy}
                          onClick={() => onBuy(item.id)}
                        >
                          {item.purchased ? '已研读' : `购买 $${item.price}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="shop-footer">
          <button
            type="button"
            className="btn-secondary"
            disabled={shopper.gold < state.shopRerollCost}
            onClick={onReroll}
          >
            <RefreshCw size={14} /> 刷新商店（${state.shopRerollCost}）
          </button>
          <button
            type="button"
            className="btn-gold"
            disabled={waitingReady}
            onClick={onNextHand}
          >
            {waitingReady ? (
              waitingLabel ?? '已选好，等待好友选购…'
            ) : (
              <>
                {hasNextShopper
                  ? `下一位：${nextShopperName} 进店`
                  : `开启 ${formatHandTitle(state.handNumber + 1)}`}{' '}
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
