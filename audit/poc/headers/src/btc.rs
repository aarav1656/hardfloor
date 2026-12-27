//! Bitcoin rules as pure functions over bytes. Targets are 32 bytes, big-endian.

use alloc::vec::Vec;

pub const RETARGET_BLOCKS: u32 = 2016;
const TARGET_TIMESPAN: u32 = 14 * 24 * 60 * 60;
/// Mainnet proof of work limit, compact form 0x1d00ffff.
const POW_LIMIT: [u8; 32] = [
    0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0,
];

pub fn le32(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

/// Bitcoin Core's SetCompact. None for zero, negative or overflowing values.
pub fn target_from_bits(bits: u32) -> Option<[u8; 32]> {
    let size = (bits >> 24) as usize;
    let mut word = bits & 0x007f_ffff;
    let negative = word != 0 && bits & 0x0080_0000 != 0;
    let overflow = word != 0 && (size > 34 || (word > 0xff && size > 33) || (word > 0xffff && size > 32));
    if negative || overflow {
        return None;
    }
    let mut t = [0u8; 32];
    if size <= 3 {
        word >>= 8 * (3 - size);
        t[28..].copy_from_slice(&word.to_be_bytes());
    } else {
        // byte i of the mantissa lands at little-endian position size - 3 + i
        for i in 0..3 {
            let pos = size - 3 + i;
            if pos < 32 {
                t[31 - pos] = (word >> (8 * i)) as u8;
            }
        }
    }
    (t != [0u8; 32]).then_some(t)
}

/// Bitcoin Core's GetCompact for a non-negative value.
pub fn bits_from_target(t: &[u8; 32]) -> u32 {
    let first = t.iter().position(|b| *b != 0).unwrap_or(32);
    let mut size = 32 - first;
    let at = |i: usize| if i < size { t[first + i] as u32 } else { 0 };
    let mut compact = (at(0) << 16) | (at(1) << 8) | at(2);
    if size < 3 {
        compact >>= 8 * (3 - size) as u32;
        compact <<= 8 * (3 - size) as u32;
    }
    if compact & 0x0080_0000 != 0 {
        compact >>= 8;
        size += 1;
    }
    compact | ((size as u32) << 24)
}

/// nBits of the first block of a new epoch, from the last block of the old one.
pub fn next_bits(prev_bits: u32, epoch_start: u32, prev_time: u32) -> Option<u32> {
    let span = prev_time
        .saturating_sub(epoch_start)
        .clamp(TARGET_TIMESPAN / 4, TARGET_TIMESPAN * 4);
    let old = target_from_bits(prev_bits)?;
    // old * span / TARGET_TIMESPAN, with 8 spare bytes above 256 bits
    let mut wide = [0u8; 40];
    let mut carry = 0u64;
    for i in (0..40).rev() {
        let limb = if i >= 8 { old[i - 8] as u64 } else { 0 };
        let v = limb * span as u64 + carry;
        wide[i] = v as u8;
        carry = v >> 8;
    }
    let mut rem = 0u64;
    for byte in wide.iter_mut() {
        let v = (rem << 8) | *byte as u64;
        *byte = (v / TARGET_TIMESPAN as u64) as u8;
        rem = v % TARGET_TIMESPAN as u64;
    }
    let mut new = [0u8; 32];
    new.copy_from_slice(&wide[8..]);
    if wide[..8] != [0u8; 8] || new > POW_LIMIT {
        new = POW_LIMIT;
    }
    Some(bits_from_target(&new))
}

pub struct Output {
    pub value: u64,
    pub script: core::ops::Range<usize>,
}

pub struct Tx {
    /// exactly one input that spends the null outpoint
    pub coinbase: bool,
    pub outputs: Vec<Output>,
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.pos.checked_add(n)?;
        let s = self.data.get(self.pos..end)?;
        self.pos = end;
        Some(s)
    }

    fn le(&mut self, n: usize) -> Option<u64> {
        let s = self.take(n)?;
        Some(s.iter().rev().fold(0u64, |v, b| (v << 8) | *b as u64))
    }

    fn varint(&mut self) -> Option<usize> {
        let first = self.le(1)?;
        let v = match first {
            0xfd => self.le(2)?,
            0xfe => self.le(4)?,
            0xff => self.le(8)?,
            _ => first,
        };
        // no count or length in a transaction can exceed its own size
        (v <= self.data.len() as u64).then_some(v as usize)
    }
}

/// Parses a non-witness serialization and requires every byte to be used.
/// The witness form starts with a zero input count, so it is refused.
pub fn parse_tx(data: &[u8]) -> Option<Tx> {
    let mut r = Reader { data, pos: 0 };
    r.take(4)?;
    let inputs = r.varint()?;
    if inputs == 0 {
        return None;
    }
    let mut coinbase = false;
    for i in 0..inputs {
        let outpoint = r.take(36)?;
        if i == 0 {
            coinbase = inputs == 1 && outpoint[..32] == [0u8; 32] && outpoint[32..] == [0xff; 4];
        }
        let len = r.varint()?;
        r.take(len)?;
        r.take(4)?;
    }
    let count = r.varint()?;
    if count == 0 {
        return None;
    }
    let mut outputs = Vec::new();
    for _ in 0..count {
        let value = r.le(8)?;
        let len = r.varint()?;
        let start = r.pos;
        r.take(len)?;
        outputs.push(Output { value, script: start..r.pos });
    }
    r.take(4)?;
    (r.pos == data.len()).then_some(Tx { coinbase, outputs })
}
