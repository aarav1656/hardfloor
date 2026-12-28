# Hardfloor, design

**Bitcoin is a ball, the put is the ground.** Open air above, solid ground below, the strike cut into the ground. The visitor moves the market price. Above the floor the ball rides the market. Below it the coin drops through a slot to the writer, the dollars land on the slab, and a dashed ring shows the price the holder escaped.

- Type: Archivo Variable for everything, using its width axis: 112 to 118 for display, 100 for text. JetBrains Mono only for hashes, addresses and keys. Display clamp(44px, 7.4vw, 112px), weight 700, tracking -0.035em, leading 0.94. Text 17px/1.55. Figures tabular.
- Colour: air #e8efe9, ground #0f3b2c (whole fields), deep #0a2a1f, ink #0a1f17, page #f5f8f5, tone #dfe9e1, muted #46594f, bitcoin #ff8a1f (the ball and the primary action, always with ink on it), ok #0d6844, bad #a8281c.
- Shape: slabs. 0 radius everywhere; the ball is the only round thing. No outlines, no shadows, no stripes: surfaces separate by tone and mass.
- Space: 4px base. Sections 120px to 160px apart on desktop, 72px on a phone. One wrap of 1200px with 24px margins.
- Motion: --ease-out cubic-bezier(0.23, 1, 0.32, 1). Press scale(0.97) 140ms. Pages crossfade 180ms. One authored moment: the price falls through the floor and the dollars land, once. With reduced motion it has already landed.
- Pages: home, how it works, who needs it, no oracle, before you send, proof; puts, write a put, headers, writer accounts, try it.
