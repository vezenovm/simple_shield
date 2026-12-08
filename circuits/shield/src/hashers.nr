//! The circuits' hash families. Each one provides a `note_owner`, a `note_hash`, a
//! `note_nullifier` and a `merkle_hash` to pass to [`crate::spend`], and uses its own hash
//! function for all four.
pub mod keccak256;
pub mod poseidon2;
pub mod sha256;
