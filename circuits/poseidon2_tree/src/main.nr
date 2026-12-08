use poseidon::poseidon2::Poseidon2;
use std::embedded_curve_ops::{EmbeddedCurveScalar, fixed_base_scalar_mul};

// Domain separators, taken from Aztec's protocol circuits
// (noir-projects/fnd/noir-protocol-circuits/crates/types/src/constants.nr).
// Giving each hash its own separator keeps note commitments, nullifiers and inner merkle nodes
// in separate domains.
global DOM_SEP__NOTE_HASH: Field = 116501019;
global DOM_SEP__NOTE_NULLIFIER: Field = 50789342;
global DOM_SEP__MERKLE_HASH: Field = 2982624097;

global TREE_DEPTH: u32 = 3;

fn main(
    recipient: pub Field,
    // Private key of note
    // all notes have the same denomination
    priv_key: Field,
    // Merkle membership proof
    note_root: pub Field,
    index: Field,
    note_hash_path: [Field; TREE_DEPTH],
    // Random secret to keep note_commitment private
    secret: Field,
    // Hash to be checked against the nullifier computed in the circuit
    nullifierHash: pub Field,
) -> pub Field {
    // Compute public key from private key to show ownership
    let pubkey = fixed_base_scalar_mul(EmbeddedCurveScalar::from_field(priv_key));

    // Compute input note commitment
    let note_commitment =
        poseidon2_hash_with_separator([pubkey.x, pubkey.y, secret], DOM_SEP__NOTE_HASH);

    // Compute input note nullifier
    let nullifier =
        poseidon2_hash_with_separator([note_commitment, index, priv_key], DOM_SEP__NOTE_NULLIFIER);
    assert_eq(nullifierHash, nullifier, "nullifier does not match the note");

    // Check that the input note commitment is in the root
    let new_root = root_from_sibling_path(note_commitment, index, note_hash_path);
    assert_eq(new_root, note_root, "note is not in the tree");

    // Cannot have unused variables, return the recipient as public output of the circuit
    recipient
}

// Same as `poseidon2_hash_with_separator` in Aztec's `types` crate.
fn poseidon2_hash_with_separator<let N: u32>(inputs: [Field; N], separator: Field) -> Field {
    Poseidon2::hash([separator].concat(inputs), N + 1)
}

// Same as `merkle_hash` in Aztec's `types` crate: the node hash of its append-only trees.
fn merkle_hash(left: Field, right: Field) -> Field {
    poseidon2_hash_with_separator([left, right], DOM_SEP__MERKLE_HASH)
}

// Same as `root_from_sibling_path` in Aztec's `types` crate.
// Returns the root of the tree from the provided leaf and its sibling path.
fn root_from_sibling_path<let N: u32>(
    leaf: Field,
    leaf_index: Field,
    sibling_path: [Field; N],
) -> Field {
    let mut node = leaf;
    let indices: [bool; N] = leaf_index.to_le_bits();

    for i in 0..N {
        let (hash_left, hash_right) = if indices[i] {
            (sibling_path[i], node)
        } else {
            (node, sibling_path[i])
        };
        node = merkle_hash(hash_left, hash_right);
    }
    node
}

mod tests {
    use super::{merkle_hash, root_from_sibling_path, TREE_DEPTH};

    // Returns every level of the tree over `leaves`: nodes[d][i] is node i at height d.
    fn tree_levels<let W: u32, let D: u32>(leaves: [Field; W]) -> [[Field; W]; D + 1] {
        let mut nodes = [leaves; D + 1];
        let mut width = W;
        for d in 1..D + 1 {
            width /= 2;
            for i in 0..width {
                nodes[d][i] = merkle_hash(nodes[d - 1][2 * i], nodes[d - 1][2 * i + 1]);
            }
        }
        nodes
    }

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
            tree_levels::<16, 4>(leaves)[4][0],
            0x2bc86dba04dfdd6352c3b1c66b2300445964e2888aa52fdb023d2e645a3d3399,
        );
        assert_eq(
            tree_levels::<16, 4>([0; 16])[4][0],
            0x1e20ad4181460cbfdc74ca773502c59b890f184efe300ebad895956d318422da,
        );
    }

    #[test]
    fn root_of_full_tree_matches_root_from_sibling_path() {
        let leaves = [11, 22, 33, 44, 55, 66, 77, 88];
        let nodes = tree_levels::<8, TREE_DEPTH>(leaves);
        let root = nodes[TREE_DEPTH][0];

        for leaf_index in 0..8 {
            let mut path = [0; TREE_DEPTH];
            let mut idx = leaf_index;
            for d in 0..TREE_DEPTH {
                path[d] = nodes[d][idx ^ 1];
                idx /= 2;
            }
            assert_eq(root_from_sibling_path(leaves[leaf_index], leaf_index as Field, path), root);
        }
    }

    #[test(should_fail)]
    fn wrong_index_gives_wrong_root() {
        let path = [1, 2, 3];
        let root = root_from_sibling_path(42, 5, path);
        assert_eq(root_from_sibling_path(42, 4, path), root);
    }
}
