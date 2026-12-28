/** Every address of the site. The build writes one HTML file for each, with its own title. */
export const PAGES = [
  { path: '/', title: 'Hardfloor: a dollar floor for your bitcoin', description: 'Lock in a price for your bitcoin. Below it, prove a Bitcoin payment and a Stellar contract pays you in USDC. Testnet.' },
  { path: '/how-it-works', title: 'How a put works · Hardfloor', description: 'A writer locks the dollars, you pay a premium, and a Bitcoin payment settles it.' },
  { path: '/why', title: 'Who needs it · Hardfloor', description: 'Miners and freelancers who earn bitcoin and pay bills in dollars.' },
  { path: '/no-oracle', title: 'No price feed, no bridge · Hardfloor', description: 'The contract checks Bitcoin proof of work itself. What it reads, and what each call costs.' },
  { path: '/before-you-send', title: 'Before you send coins · Hardfloor', description: 'The rules that decide whether a Bitcoin payment is paid out.' },
  { path: '/proof', title: 'Proof on testnet · Hardfloor', description: 'A put settled with a real Bitcoin payment, and every call the contract refused.' },
  { path: '/puts', title: 'Puts · Hardfloor', description: 'Floors on sale and floors in use, read from Stellar testnet.' },
  { path: '/puts/write', title: 'Write a put · Hardfloor', description: 'Lock a strike in USDC and earn the premium.' },
  { path: '/puts/headers', title: 'Bitcoin headers · Hardfloor', description: 'The Bitcoin blocks the contract holds, and a button to send it the missing ones.' },
  { path: '/writers', title: 'Writer accounts · Hardfloor', description: 'Lock the money with one key and offer puts with another.' },
  { path: '/try', title: 'Try it · Hardfloor', description: 'Run a whole put on testnet against real Bitcoin blocks. No wallet needed.' },
];
