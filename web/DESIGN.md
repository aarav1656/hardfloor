# Hardfloor, design

**A dark trading screen with one orange.** Near-black ground, hairline borders, light text, and a single bitcoin orange for the mark, the payoff line and the main action. Every figure is read from testnet or recorded from it and sits in a ticket or a table.

- Type: Inter Variable for the interface and the titles, JetBrains Mono for hashes, addresses and keys. Page title 34/44px medium, section title 28/34px, body 16 to 17px, secondary text in muted foreground. Figures are tabular.
- Colour: background #0d0d0f, card #151518, muted #1b1b1f, border #28282e, foreground #f3f3f4, muted foreground #a0a0a9, brand #f7931a with brand-foreground #160c00 and brand-soft #2b1f10, good #4cc38a, warn #f1b04c, bad #f0655a, each with a soft form. Nothing outside these tokens.
- Shape: 10px base radius. 18px tickets and tables with a hairline border, 10px controls, buttons of 44px and 48px. Records are tables; on a phone each row becomes a stacked card with its labels.
- Space: one wrap of 1200px with 20px margins on a phone and 32px above. Page heads sit on a hairline; section heads put the title left and its sentence right.
- Pieces: `components/site.tsx` holds PageHead, Figure, SectionHead, Row, Status, Notice, Ticket and DataTable. `components/Payoff.tsx` draws the payoff chart of a put: the line with the floor and the line without it. A put on sale is a row of the table with a Buy action.
- Motion: colour and shadow transitions only. With reduced motion every animation and transition is off.
- Pages: home, how it works, who needs it, no oracle, before you send, proof; puts, write a put, headers, writer accounts, try it.
