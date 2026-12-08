//! sha256 for everything, following Aztec's sha256 helpers in its `types` crate
//! (`types/src/hash.nr`). Each hash is the sha256 of fields written as 32 big-endian bytes,
//! truncated to its first 31 bytes so that it fits in a field.
//!
//! The note owner, commitment and nullifier put a 4-byte separator before their fields, as
//! `accumulate_sha256_with_separator` does; the commitment is exactly
//! `accumulate_sha256_with_separator(DOM_SEP__NOTE_HASH, owner, secret)`. The merkle node hash is
//! Aztec's `sha_merkle_hash`, which has no separator, so a contract can compute it as
//! `uint256(sha256(abi.encodePacked(left, right))) >> 8`. Its 64-byte preimage cannot be read as
//! the 36-, 68- or 100-byte preimage of a note owner, commitment or nullifier.
//!
//! Compiling a circuit that uses this family prints `bug: Brillig function call isn't properly
//! covered by a manual constraint` from inside noir-lang/sha256 (noir-lang/sha256#61). It is a
//! false positive here. Every preimage has a fixed length, and for every message block,
//! `build_msg_block` asserts each of the block's 16 words against the four message bytes it
//! packs, so the unconstrained helper that builds the block cannot return anything else.
use crate::{
    bytes::{field_from_bytes_32_trunc, fields_to_be_bytes, separator_and_fields_to_be_bytes},
    DOM_SEP__NOTE_HASH,
    DOM_SEP__NOTE_NULLIFIER,
    DOM_SEP__NOTE_OWNER,
};
use sha256::digest;

// Same as `sha256_to_field` in Aztec's `types` crate.
pub fn sha256_to_field<let N: u32>(bytes: [u8; N]) -> Field {
    field_from_bytes_32_trunc(digest(bytes))
}

// Same as `accumulate_sha256_with_separator` in Aztec's `types` crate, for any number of fields.
pub fn sha256_hash_with_separator<let N: u32>(inputs: [Field; N], separator: u32) -> Field {
    sha256_to_field(separator_and_fields_to_be_bytes(separator, inputs))
}

pub fn note_owner(priv_key: Field) -> Field {
    sha256_hash_with_separator([priv_key], DOM_SEP__NOTE_OWNER)
}

pub fn note_hash(owner: Field, secret: Field) -> Field {
    sha256_hash_with_separator([owner, secret], DOM_SEP__NOTE_HASH)
}

pub fn note_nullifier(note_commitment: Field, index: Field, priv_key: Field) -> Field {
    sha256_hash_with_separator([note_commitment, index, priv_key], DOM_SEP__NOTE_NULLIFIER)
}

// Same as `sha_merkle_hash` (`accumulate_sha256`) in Aztec's `types` crate.
pub fn merkle_hash(left: Field, right: Field) -> Field {
    sha256_to_field(fields_to_be_bytes([left, right]))
}

mod tests {
    use crate::test_utils::tree_levels;
    use super::merkle_hash;

    // The expected root comes from `test_merkle_roots_match_typescript` in Aztec's
    // `types/src/merkle_tree/root.nr`, where Aztec checks `sha_merkle_hash` against its
    // TypeScript trees.
    #[test]
    fn merkle_hash_matches_aztec() {
        let mut leaves = [0; 16];
        for i in 0..16 {
            leaves[i] = (i + 1) as Field;
        }
        assert_eq(
            tree_levels::<16, 4>(leaves, merkle_hash)[4][0],
            0x00b007869b8a5e2a9b3b580a318e702cea04b2f5438f2e26743f545e4d1ecbdb,
        );
    }
}
