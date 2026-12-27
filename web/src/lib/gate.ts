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

export function addressGate(g: GateInput): { show: boolean; reasons: string[]; lastSafeBlock: number; blocksLeft: number } {
  const blocksLeft = g.expiryHeight - g.publicTip;
  const reasons: string[] = [];
  if (!g.sold) reasons.push('The put is not in the sold state, so a payment would earn nothing.');
  if (!g.isHolder) reasons.push('Connect the account that bought this put. Only that account is paid.');
  if (g.now - g.contractTip.time > g.maxTipAge) reasons.push('The contract headers are stale. Relay headers first.');
  if (g.contractTip.hash !== g.publicHashAtContractTip)
    reasons.push('The contract is on a different chain from the public Bitcoin sources. Relay headers and check again.');
  if (blocksLeft < SAFE_MARGIN_BLOCKS)
    reasons.push(`Only ${Math.max(0, blocksLeft)} blocks are left, under the ${SAFE_MARGIN_BLOCKS} this app requires. A late payment is lost.`);
  return { show: reasons.length === 0, reasons, lastSafeBlock: g.expiryHeight, blocksLeft };
}
