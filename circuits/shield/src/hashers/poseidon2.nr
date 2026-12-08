//! Poseidon2 for everything, as in Aztec's protocol circuits.
use crate::{DOM_SEP__MERKLE_HASH, DOM_SEP__NOTE_HASH, DOM_SEP__NOTE_NULLIFIER, DOM_SEP__NOTE_OWNER};
use poseidon::poseidon2::Poseidon2;

// Same as `poseidon2_hash_with_separator` in Aztec's `types` crate.
pub fn poseidon2_hash_with_separator<let N: u32>(inputs: [Field; N], separator: u32) -> Field {
    Poseidon2::hash([separator as Field].concat(inputs), N + 1)
}

pub fn note_owner(priv_key: Field) -> Field {
    poseidon2_hash_with_separator([priv_key], DOM_SEP__NOTE_OWNER)
}

pub fn note_hash(owner: Field, secret: Field) -> Field {
    poseidon2_hash_with_separator([owner, secret], DOM_SEP__NOTE_HASH)
}

pub fn note_nullifier(note_commitment: Field, index: Field, priv_key: Field) -> Field {
    poseidon2_hash_with_separator([note_commitment, index, priv_key], DOM_SEP__NOTE_NULLIFIER)
}

// Same as `merkle_hash` in Aztec's `types` crate: the node hash of its append-only trees.
pub fn merkle_hash(left: Field, right: Field) -> Field {
    poseidon2_hash_with_separator([left, right], DOM_SEP__MERKLE_HASH)
}

mod tests {
    use crate::test_utils::tree_levels;
    use super::merkle_hash;

    // The expected roots come from `test_merkle_roots_match_typescript` in Aztec's
    // `types/src/merkle_tree/root.nr`, where Aztec checks `merkle_hash` against its TypeScript
    // trees. Matching them shows this tree hashes nodes exactly as Aztec's does.
    #[test]
    fn merkle_hash_matches_aztec() {
        let mut leaves = [0; 16];
        for i in 0..16 {
            leaves[i] = (i + 1) as Field;
        }
        assert_eq(
            tree_levels::<16, 4>(leaves, merkle_hash)[4][0],
            0x2bc86dba04dfdd6352c3b1c66b2300445964e2888aa52fdb023d2e645a3d3399,
        );
        assert_eq(
            tree_levels::<16, 4>([0; 16], merkle_hash)[4][0],
            0x1e20ad4181460cbfdc74ca773502c59b890f184efe300ebad895956d318422da,
        );
    }
}
