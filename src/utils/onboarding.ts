/**
 * 渐进式新手微提示（Just-in-Time Onboarding）持久化管理器
 * 借鉴《小丑牌（Balatro）》与《杀戮尖塔》：不在开局塞文字墙，仅在玩家人生第一次遇到关键机制时
 * 弹出 1~2 行轻气泡，每条终身只出现 1 次，且支持一键静音或随时重置。
 */

export type TipKey =
  | 'first_turn'
  | 'first_special_tile'
  | 'first_claim'
  | 'first_tenpai'
  | 'first_shop'
  | 'first_settlement';

export interface CoachTip {
  key: TipKey;
  title: string;
  body: string;
  accent?: 'gold' | 'blue' | 'purple' | 'red';
}

const SEEN_STORAGE_KEY = 'jm_seen_tips_v1';
const MUTED_STORAGE_KEY = 'jm_tips_muted_v1';

export function isOnboardingMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOnboardingMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTED_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getSeenTips(): Set<TipKey> {
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as TipKey[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function hasSeenTip(key: TipKey): boolean {
  return getSeenTips().has(key);
}

export function markTipSeen(key: TipKey): void {
  try {
    const set = getSeenTips();
    set.add(key);
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

export function resetOnboardingTips(): void {
  try {
    window.localStorage.removeItem(SEEN_STORAGE_KEY);
    window.localStorage.setItem(MUTED_STORAGE_KEY, '0');
  } catch {
    // ignore
  }
}

/**
 * 将护身符或规则说明中的关键数值自动拆分为带 Balatro 语义色彩的片段
 * 蓝 = 底分，红 = 倍率/乘算，金 = 金币，紫 = 特殊材质/赖子
 */
export interface StyledToken {
  text: string;
  tone?: 'chips' | 'mult' | 'gold' | 'special';
}

const TOKEN_RE =
  /(\+\d+\s*底分|[×x]\d+(?:\.\d+)?\s*倍率?|\+\d+(?:\.\d+)?\s*倍率|\+?\$?\d+\s*金币|\+\$\d+|\$\d+|百搭赖子|玻璃牌|黄金牌|钢铁牌|赤宝牌|蓝图复制师|金钟护体)/g;

export function tokenizeSemanticText(text: string): StyledToken[] {
  const out: StyledToken[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      out.push({ text: text.slice(last, m.index) });
    }
    const val = m[0];
    let tone: StyledToken['tone'] = 'special';
    if (val.includes('底分')) tone = 'chips';
    else if (val.includes('倍') || val.startsWith('×') || val.startsWith('x')) tone = 'mult';
    else if (val.includes('$') || val.includes('金币')) tone = 'gold';
    out.push({ text: val, tone });
    last = m.index + val.length;
  }
  if (last < text.length) {
    out.push({ text: text.slice(last) });
  }
  return out;
}
