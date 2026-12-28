const CONTRACT: Record<number, string> = {
  2: 'The headers are not a whole number of 80-byte records.',
  3: 'The first header does not connect to any block the contract knows within 144 blocks of its tip.',
  4: 'That branch starts more than 144 blocks below the tip.',
  5: 'A header does not carry its stated proof of work.',
  6: 'A header states a difficulty the chain does not allow.',
  7: 'A header is older than the median of the last 11 blocks.',
  8: 'A header is more than two hours ahead of ledger time.',
  9: 'The contract does not hold a block at that height yet. Relay headers first.',
  10: 'The block does not have enough confirmations yet.',
  11: 'A transaction of that length cannot be proven.',
  12: 'The transaction bytes do not parse.',
  13: 'The coinbase argument is not a coinbase transaction.',
  14: 'The two Merkle branches do not have the same depth.',
  15: 'The Merkle branch does not reach the block.',
  101: 'An amount is zero or out of range.',
  102: 'That Bitcoin script type is not accepted.',
  103: 'That Bitcoin address has already been used by a put. Use a new one.',
  104: 'The expiry or sale deadline is not valid.',
  105: 'There is no put with that number.',
  106: 'That put is not open for sale.',
  107: 'That put is not in the sold state.',
  108: 'The sale of that put has closed.',
  109: 'The contract header tip is too old. Relay headers first.',
  110: 'The put expires too soon to be bought.',
  111: 'The expiry is too far away.',
  112: 'So many strikes are sold and unsettled that this put would need more than 2160 confirmations.',
  113: 'That payment was mined before the put was bought.',
  114: 'That payment was mined after the last block of the put.',
  115: 'No output of that transaction pays enough to the address of this put.',
  116: 'That Bitcoin payment has already been used.',
  117: 'The put has not expired yet.',
  118: 'Reclaim has already been started.',
  119: 'Reclaim has not been started.',
  120: 'The challenge period is still running.',
  121: 'There is nothing to withdraw.',
  122: 'The contract settings are not valid.',
  201: 'The mandate is not valid: the delegate, the addresses, the price, the fee, the budget or the end time is out of range.',
  202: 'This account has no mandate, so the delegate can do nothing.',
  203: 'The account that signed is not the delegate the owner named.',
  204: 'The delegate may only offer a put, cancel an unsold offer or collect a credit. This call is none of those.',
  205: 'The mandate has ended.',
  206: 'That Bitcoin address is not on the owner\'s list.',
  207: 'The strike asks for more per bitcoin than the owner allows.',
  208: 'The fee is under the owner\'s lowest fee.',
  209: 'The strike is over the budget the owner left.',
  210: 'The put ends after the last block the owner allows.',
  211: 'The owner signed this mandate before the last offer, revoke or mandate. It is void.',
};

/** The words of anything thrown. The RPC client throws plain objects with a message. */
export const words = (err: unknown) => String((err as { message?: unknown } | null)?.message ?? err);

/** Contract error number inside a simulation failure, if there is one. */
export const contractCode = (err: unknown) => {
  const m = /Error\(Contract, #(\d+)\)/.exec(words(err));
  return m ? Number(m[1]) : null;
};

/** The sentence of a contract refusal without the "Refused (contract error N)" lead, for places that already say Refused. */
export const reason = (err: unknown) => {
  const code = contractCode(err);
  return code !== null && CONTRACT[code] ? CONTRACT[code] : explain(err);
};

export function explain(err: unknown): string {
  const text = words(err);
  const code = contractCode(text);
  if (code !== null && CONTRACT[code]) return `Refused (contract error ${code}). ${CONTRACT[code]}`;
  if (/trustline entry is missing/i.test(text)) return 'This account has no USDC trustline. Press Get test USDC at the top of the Puts page: it adds the trustline and buys test USDC.';
  if (/balance is not sufficient|resulting balance/i.test(text)) return 'Not enough USDC or XLM in this account. Press Get test USDC at the top of the Puts page to buy test USDC with test XLM.';
  if (/reject|denied|declined|cancel/i.test(text)) return 'Signing was cancelled. Nothing was sent.';
  return text.length > 300 ? text.slice(0, 300) + '...' : text;
}
