//! Byte encodings for the sha256 and keccak256 hash families. They follow Aztec's sha256 helpers
//! in its `types` crate (`types/src/hash.nr` and `types/src/utils/field.nr`).

/// Each field as 32 big-endian bytes, one after the other: the preimage of `accumulate_sha256` in
/// Aztec's `types` crate when `N` is 2.
pub fn fields_to_be_bytes<let N: u32>(fields: [Field; N]) -> [u8; 32 * N] {
    let mut bytes = [0; 32 * N];
    for i in 0..N {
        let field_bytes: [u8; 32] = fields[i].to_be_bytes();
        for j in 0..32 {
            bytes[32 * i + j] = field_bytes[j];
        }
    }
    bytes
}

/// `separator` as 4 big-endian bytes, followed by `fields_to_be_bytes(fields)`: the preimage of
/// `accumulate_sha256_with_separator` in Aztec's `types` crate when `N` is 2.
pub fn separator_and_fields_to_be_bytes<let N: u32>(
    separator: u32,
    fields: [Field; N],
) -> [u8; 4 + 32 * N] {
    let separator_bytes: [u8; 4] = (separator as Field).to_be_bytes();
    let field_bytes = fields_to_be_bytes(fields);
    let mut bytes = [0; 4 + 32 * N];
    for i in 0..4 {
        bytes[i] = separator_bytes[i];
    }
    for i in 0..32 * N {
        bytes[4 + i] = field_bytes[i];
    }
    bytes
}

/// The first 31 bytes of `bytes` as a big-endian integer, i.e. a 32-byte digest shifted right by
/// 8 bits, which always fits in a field. Same as `field_from_bytes_32_trunc` in Aztec's `types`
/// crate.
pub fn field_from_bytes_32_trunc(bytes: [u8; 32]) -> Field {
    let mut field = 0;
    for i in 0..31 {
        field = field * 256 + bytes[i] as Field;
    }
    field
}

mod tests {
    use super::{field_from_bytes_32_trunc, fields_to_be_bytes, separator_and_fields_to_be_bytes};

    #[test]
    fn field_from_bytes_32_trunc_drops_the_last_byte() {
        let mut bytes = [0; 32];
        for i in 0..32 {
            bytes[i] = (i + 1) as u8;
        }
        assert_eq(
            field_from_bytes_32_trunc(bytes),
            0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f,
        );
        assert_eq(field_from_bytes_32_trunc([0xff; 32]), 2.pow_32(248) - 1);
    }

    #[test]
    fn fields_are_big_endian_and_follow_the_separator() {
        // -1 is the BN254 scalar field modulus minus one.
        let minus_one = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000000;
        let fields = fields_to_be_bytes([5, minus_one]);
        let bytes = separator_and_fields_to_be_bytes(0x01020304, [5, minus_one]);
        assert_eq(-1, minus_one);
        assert_eq(fields.len(), 64);
        assert_eq(bytes.len(), 68);

        assert_eq([bytes[0], bytes[1], bytes[2], bytes[3]], [1, 2, 3, 4]);
        for i in 0..64 {
            assert_eq(bytes[4 + i], fields[i]);
        }
        for i in 0..31 {
            assert_eq(fields[i], 0);
        }
        assert_eq(fields[31], 5);
        assert_eq([fields[32], fields[33], fields[34]], [0x30, 0x64, 0x4e]);
        assert_eq([fields[60], fields[61], fields[62], fields[63]], [0xf0, 0x00, 0x00, 0x00]);
    }
}
