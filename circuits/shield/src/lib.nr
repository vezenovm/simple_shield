//! The spend logic shared by the circuits in this workspace. Each circuit picks one hash family
//! from [`hashers`] and passes its functions to [`spend`].
pub mod bytes;
pub mod hashers;
mod test_utils;

// Domain separators. Giving each hash its own separator keeps note owners, note commitments,
// nullifiers and inner merkle nodes in separate domains.

// Taken from Aztec's protocol circuits
// (noir-projects/fnd/noir-protocol-circuits/crates/types/src/constants.nr).
pub global DOM_SEP__NOTE_HASH: u32 = 116501019;
pub global DOM_SEP__NOTE_NULLIFIER: u32 = 50789342;
pub global DOM_SEP__MERKLE_HASH: u32 = 2982624097;

// The separator for deriving a note's owner from its private key. Aztec has no such constant, so
// this one is derived the way Aztec derives its own (`hashed_values_match_derived` in its
// `types/src/constants_tests.nr`), under this repository's prefix:
// `poseidon2_hash_bytes("simple_shield_dom_sep__note_owner") as u32`. The tests below check the
// derivation.
pub global DOM_SEP__NOTE_OWNER: u32 = 1993614983;

/// Checks that the prover can spend a note: they know the private key and secret of a note whose
/// commitment is the leaf at `index` of the merkle tree with root `note_root`, and
/// `nullifier_hash` is that note's nullifier.
///
/// The hash functions are the circuit's hash family:
/// - `owner_hasher(priv_key)` derives the note's owner from its private key,
/// - `note_hasher(owner, secret)` computes the note commitment,
/// - `nullifier_hasher(note_commitment, index, priv_key)` computes the note's nullifier,
/// - `merkle_hasher(left, right)` hashes two sibling nodes of the tree into their parent.
pub fn spend<let TREE_DEPTH: u32>(
    priv_key: Field,
    note_root: Field,
    index: Field,
    note_hash_path: [Field; TREE_DEPTH],
    secret: Field,
    nullifier_hash: Field,
    owner_hasher: fn(Field) -> Field,
    note_hasher: fn(Field, Field) -> Field,
    nullifier_hasher: fn(Field, Field, Field) -> Field,
    merkle_hasher: fn(Field, Field) -> Field,
) {
    // Derive the note's owner from the private key to show ownership. The owner only ever
    // appears inside the note commitment, so a hash does the job of a public key here without a
    // discrete-log assumption.
    let owner = owner_hasher(priv_key);

    // Compute input note commitment
    let note_commitment = note_hasher(owner, secret);

    // Compute input note nullifier
    let nullifier = nullifier_hasher(note_commitment, index, priv_key);
    assert_eq(nullifier_hash, nullifier, "nullifier does not match the note");

    // Check that the input note commitment is in the root
    let root =
        root_from_sibling_path_with_hasher(note_commitment, index, note_hash_path, merkle_hasher);
    assert_eq(root, note_root, "note is not in the tree");
}

/// Same as `root_from_sibling_path_with_hasher` in Aztec's `types` crate
/// (`types/src/merkle_tree/root.nr`).
/// Returns the root of the tree from the provided leaf and its sibling path, hashing each node
/// with its sibling using `hasher(left, right)`.
pub fn root_from_sibling_path_with_hasher<let N: u32>(
    leaf: Field,
    leaf_index: Field,
    sibling_path: [Field; N],
    hasher: fn(Field, Field) -> Field,
) -> Field {
    let mut node = leaf;
    let indices: [bool; N] = leaf_index.to_le_bits();

    for i in 0..N {
        let (hash_left, hash_right) = if indices[i] {
            (sibling_path[i], node)
        } else {
            (node, sibling_path[i])
        };
        node = hasher(hash_left, hash_right);
    }
    node
}

mod tests {
    use super::{
        DOM_SEP__MERKLE_HASH,
        DOM_SEP__NOTE_HASH,
        DOM_SEP__NOTE_NULLIFIER,
        DOM_SEP__NOTE_OWNER,
        hashers::{keccak256, poseidon2, sha256},
        root_from_sibling_path_with_hasher,
        spend,
    };
    use super::test_utils::{sibling_path, tree_levels};
    use poseidon::poseidon2::Poseidon2;

    // Aztec's `poseidon2_hash_bytes` (`types/src/hash.nr`): the bytes packed into 31-byte
    // little-endian chunks, hashed with Poseidon2.
    fn poseidon2_hash_bytes<let N: u32>(bytes: [u8; N]) -> Field {
        let mut chunks = [0; (N + 30) / 31];
        for i in 0..N {
            chunks[i / 31] += (bytes[i] as Field) * 256.pow_32((i % 31) as Field);
        }
        Poseidon2::hash(chunks, chunks.len())
    }

    #[test]
    fn separators_are_derived_from_their_names() {
        // Aztec's own derivation reproduces its separators...
        assert_eq(
            poseidon2_hash_bytes("az_dom_sep__note_hash".as_bytes()) as u32,
            DOM_SEP__NOTE_HASH,
        );
        assert_eq(
            poseidon2_hash_bytes("az_dom_sep__note_nullifier".as_bytes()) as u32,
            DOM_SEP__NOTE_NULLIFIER,
        );
        assert_eq(
            poseidon2_hash_bytes("az_dom_sep__merkle_hash".as_bytes()) as u32,
            DOM_SEP__MERKLE_HASH,
        );
        // ...and the same derivation under this repository's prefix gives the owner's.
        assert_eq(
            poseidon2_hash_bytes("simple_shield_dom_sep__note_owner".as_bytes()) as u32,
            DOM_SEP__NOTE_OWNER,
        );
        let separators = [DOM_SEP__NOTE_HASH, DOM_SEP__NOTE_NULLIFIER, DOM_SEP__MERKLE_HASH];
        for separator in separators {
            assert(separator != DOM_SEP__NOTE_OWNER);
        }
    }

    global MERKLE_HASHERS: [fn(Field, Field) -> Field; 3] =
        [poseidon2::merkle_hash, sha256::merkle_hash, keccak256::merkle_hash];

    #[test]
    fn root_of_full_tree_matches_root_from_sibling_path() {
        let leaves = [11, 22, 33, 44, 55, 66, 77, 88];
        for hasher in MERKLE_HASHERS {
            let nodes = tree_levels::<8, 3>(leaves, hasher);
            for leaf_index in 0..8 {
                let path = sibling_path(nodes, leaf_index);
                assert_eq(
                    root_from_sibling_path_with_hasher(
                        leaves[leaf_index],
                        leaf_index as Field,
                        path,
                        hasher,
                    ),
                    nodes[3][0],
                );
            }
        }
    }

    #[test(should_fail)]
    fn wrong_index_gives_wrong_root() {
        let path = [1, 2, 3];
        let hasher = poseidon2::merkle_hash;
        let root = root_from_sibling_path_with_hasher(42, 5, path, hasher);
        assert_eq(root_from_sibling_path_with_hasher(42, 4, path, hasher), root);
    }

    // The hash functions of one family, in the order `spend` takes them.
    struct Family {
        owner: fn(Field) -> Field,
        note: fn(Field, Field) -> Field,
        nullifier: fn(Field, Field, Field) -> Field,
        merkle: fn(Field, Field) -> Field,
    }

    global POSEIDON2: Family = Family {
        owner: poseidon2::note_owner,
        note: poseidon2::note_hash,
        nullifier: poseidon2::note_nullifier,
        merkle: poseidon2::merkle_hash,
    };
    global SHA256: Family = Family {
        owner: sha256::note_owner,
        note: sha256::note_hash,
        nullifier: sha256::note_nullifier,
        merkle: sha256::merkle_hash,
    };
    global KECCAK256: Family = Family {
        owner: keccak256::note_owner,
        note: keccak256::note_hash,
        nullifier: keccak256::note_nullifier,
        merkle: keccak256::merkle_hash,
    };

    global PRIV_KEY: Field = 0x616c696365;
    global SECRET: Field = 0x1929ea3ab8d9106a899386883d9428f8256cfedb3c4f6b66bf4aa4d28a79988f;
    global INDEX: u32 = 5;

    fn note_commitment(family: Family, priv_key: Field, secret: Field) -> Field {
        (family.note)((family.owner)(priv_key), secret)
    }

    // A depth-3 tree whose leaf `INDEX` is the note of `PRIV_KEY` and `SECRET`.
    fn note_tree(family: Family) -> [[Field; 8]; 4] {
        let mut leaves = [1, 2, 3, 4, 5, 6, 7, 8];
        leaves[INDEX] = note_commitment(family, PRIV_KEY, SECRET);
        tree_levels::<8, 3>(leaves, family.merkle)
    }

    // Spends a note of `priv_key` and `secret` from the tree `nodes`, claiming it is at `index`
    // and using the sibling path of leaf `path_index`. The nullifier is the one of that note at
    // `index`, so that only the merkle check can fail.
    fn spend_from(
        family: Family,
        nodes: [[Field; 8]; 4],
        priv_key: Field,
        secret: Field,
        index: Field,
        path_index: u32,
    ) {
        let nullifier =
            (family.nullifier)(note_commitment(family, priv_key, secret), index, priv_key);
        spend(
            priv_key,
            nodes[3][0],
            index,
            sibling_path(nodes, path_index),
            secret,
            nullifier,
            family.owner,
            family.note,
            family.nullifier,
            family.merkle,
        );
    }

    #[test]
    fn spends_a_note_with_each_hash_family() {
        for family in [POSEIDON2, SHA256, KECCAK256] {
            spend_from(
                family,
                note_tree(family),
                PRIV_KEY,
                SECRET,
                INDEX as Field,
                INDEX,
            );
        }
    }

    #[test(should_fail_with = "nullifier does not match the note")]
    fn rejects_a_nullifier_of_another_index() {
        let nodes = note_tree(SHA256);
        let commitment = note_commitment(SHA256, PRIV_KEY, SECRET);
        let other_nullifier = sha256::note_nullifier(commitment, (INDEX + 1) as Field, PRIV_KEY);
        spend(
            PRIV_KEY,
            nodes[3][0],
            INDEX as Field,
            sibling_path(nodes, INDEX),
            SECRET,
            other_nullifier,
            SHA256.owner,
            SHA256.note,
            SHA256.nullifier,
            SHA256.merkle,
        );
    }

    #[test(should_fail_with = "note is not in the tree")]
    fn rejects_a_note_at_the_wrong_index() {
        let wrong_index = INDEX - 1;
        spend_from(
            SHA256,
            note_tree(SHA256),
            PRIV_KEY,
            SECRET,
            wrong_index as Field,
            wrong_index,
        );
    }

    // The nullifier commits to the index, so an index outside the tree that selected the same
    // leaf would give the note a second nullifier. The index must fit in the tree's depth.
    #[test(should_fail_with = "Field failed to decompose into specified 3 limbs")]
    fn rejects_an_index_outside_the_tree() {
        let outside_index = (INDEX + 8) as Field;
        spend_from(
            SHA256,
            note_tree(SHA256),
            PRIV_KEY,
            SECRET,
            outside_index,
            INDEX,
        );
    }

    #[test(should_fail_with = "note is not in the tree")]
    fn rejects_a_wrong_secret() {
        spend_from(
            KECCAK256,
            note_tree(KECCAK256),
            PRIV_KEY,
            SECRET + 1,
            INDEX as Field,
            INDEX,
        );
    }

    #[test]
    fn owner_depends_on_the_private_key() {
        for family in [POSEIDON2, SHA256, KECCAK256] {
            assert((family.owner)(PRIV_KEY) != (family.owner)(PRIV_KEY + 1));
        }
    }

    #[test(should_fail_with = "note is not in the tree")]
    fn rejects_another_private_key() {
        spend_from(
            KECCAK256,
            note_tree(KECCAK256),
            PRIV_KEY + 1,
            SECRET,
            INDEX as Field,
            INDEX,
        );
    }
}
