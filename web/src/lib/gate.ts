/** The one decision that can cost a holder real bitcoin: may the app show the address to pay? */

/** A payment needs room to be mined: refuse when fewer blocks than this are left. */
export const SAFE_MARGIN_BLOCKS = 6;

export type GateInput = {
  sold: boolean;
  /** the connected account is the recorded holder */
  isHolder: boolean;
  expiryHeight: number;
  now: number;
  maxTipAge: number;
  contractTip: { height: number; hash: string; time: number };
  /** tip height both public Bitcoin sources have */
  publicTip: number;
  /** block hash the public sources give at the contract tip height, explorer order */
  publicHashAtContractTip: string;
};

/** The contract's rule: a tip is stale when it is older than the limit. Exactly equal is still fresh. */
export function tipFreshness(now: number, tipTime: number, maxTipAge: number) {
  const ageSecs = now - tipTime;
  return { ageSecs, stale: ageSecs > maxTipAge, freshForSecs: Math.max(0, maxTipAge - ageSecs) };
}

export type BuyInput = {
  now: number;
  sellBy: number;
  expiryHeight: number;
  maxTipAge: number;
  minExpiryBlocks: number;
  contractTip: { height: number; time: number };
  /** newest block both public sources have: where the contract's tip lands once it is brought up to date */
  publicTip?: number;
};

/**
 * Mirrors the contract's buy checks that the page can read, so a refusal is explained before it is paid for.
 * A stale tip is not a refusal: the buy button sends the missing headers first, so the expiry rule is
 * checked against the tip the contract will have after that.
 */
export function buyGate(g: BuyInput): { stale: boolean; reasons: string[] } {
  const stale = tipFreshness(g.now, g.contractTip.time, g.maxTipAge).stale;
  const reasons: string[] = [];
  if (g.now > g.sellBy) reasons.push('The sale of this put has closed.');
  const tip = stale ? Math.max(g.contractTip.height, g.publicTip ?? 0) : g.contractTip.height;
  if (g.expiryHeight < tip + g.minExpiryBlocks)
    reasons.push(`This put ends at block ${g.expiryHeight}, under ${g.minExpiryBlocks} blocks above ${stale ? 'the newest Bitcoin block' : "the contract's block"} ${tip}.`);
  return { stale, reasons };
}

export function addressGate(g: GateInput): { show: boolean; reasons: string[]; lastSafeBlock: number; blocksLeft: number } {
  const blocksLeft = g.expiryHeight - g.publicTip;
  const reasons: string[] = [];
  if (!g.sold) reasons.push('The put is not in the sold state, so a payment would earn nothing.');
  if (!g.isHolder) reasons.push('Connect the account that bought this put. Only that account is paid.');
  if (tipFreshness(g.now, g.contractTip.time, g.maxTipAge).stale) reasons.push('The contract headers are stale. Relay headers first.');
  if (g.contractTip.hash !== g.publicHashAtContractTip)
    reasons.push('The contract is on a different chain from the public Bitcoin sources. Relay headers and check again.');
  if (blocksLeft < SAFE_MARGIN_BLOCKS)
    reasons.push(`Only ${Math.max(0, blocksLeft)} blocks are left, under the ${SAFE_MARGIN_BLOCKS} this app requires. A late payment is lost.`);
  return { show: reasons.length === 0, reasons, lastSafeBlock: g.expiryHeight, blocksLeft };
}
