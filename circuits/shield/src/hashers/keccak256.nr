//! keccak256 for everything: the same construction as the sha256 family (see `super::sha256`),
//! with Ethereum's keccak256 in place of sha256. A contract can compute the merkle node hash as
//! `uint256(keccak256(abi.encodePacked(left, right))) >> 8`.
use crate::{
    bytes::{field_from_bytes_32_trunc, fields_to_be_bytes, separator_and_fields_to_be_bytes},
    DOM_SEP__NOTE_HASH,
    DOM_SEP__NOTE_NULLIFIER,
    DOM_SEP__NOTE_OWNER,
};
use keccak256::keccak256;

pub fn keccak256_to_field<let N: u32>(bytes: [u8; N]) -> Field {
    field_from_bytes_32_trunc(keccak256(bytes, N))
}

pub fn keccak256_hash_with_separator<let N: u32>(inputs: [Field; N], separator: u32) -> Field {
    keccak256_to_field(separator_and_fields_to_be_bytes(separator, inputs))
}

pub fn note_owner(priv_key: Field) -> Field {
    keccak256_hash_with_separator([priv_key], DOM_SEP__NOTE_OWNER)
}

pub fn note_hash(owner: Field, secret: Field) -> Field {
    keccak256_hash_with_separator([owner, secret], DOM_SEP__NOTE_HASH)
}

pub fn note_nullifier(note_commitment: Field, index: Field, priv_key: Field) -> Field {
    keccak256_hash_with_separator([note_commitment, index, priv_key], DOM_SEP__NOTE_NULLIFIER)
}

pub fn merkle_hash(left: Field, right: Field) -> Field {
    keccak256_to_field(fields_to_be_bytes([left, right]))
}

mod tests {
    use crate::test_utils::tree_levels;
    use super::merkle_hash;

    // Aztec has no keccak256 tree, so this root over the same leaves as the sha256 and Poseidon2
    // tests was computed outside Noir, with OpenSSL's and Foundry's (`cast keccak`) keccak256.
    // test/MerkleTree.test.ts checks the same root with @noble/hashes.
    #[test]
    fn merkle_hash_matches_reference_root() {
        let mut leaves = [0; 16];
        for i in 0..16 {
            leaves[i] = (i + 1) as Field;
        }
        assert_eq(
            tree_levels::<16, 4>(leaves, merkle_hash)[4][0],
            0x0033fbab26495e60b2a78f73c22642ecbd2568dac71738febddd3106a3162107,
        );
    }
}
