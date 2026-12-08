use shield::hashers::keccak256::{merkle_hash, note_hash, note_nullifier, note_owner};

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
    shield::spend(
        priv_key,
        note_root,
        index,
        note_hash_path,
        secret,
        nullifierHash,
        note_owner,
        note_hash,
        note_nullifier,
        merkle_hash,
    );

    // Cannot have unused variables, return the recipient as public output of the circuit
    recipient
}
