import { createHash } from "crypto";
import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToField, Field, fieldToBytes, toField } from "./fields.js";

// Domain separators used by the circuits (circuits/shield/src/lib.nr). The first three are
// Aztec's protocol constants. DOM_SEP__NOTE_OWNER is this repository's own, derived the way Aztec
// derives its separators (see test/hashers.test.ts).
export const DOM_SEP__NOTE_HASH = 116501019n;
export const DOM_SEP__NOTE_NULLIFIER = 50789342n;
export const DOM_SEP__MERKLE_HASH = 2982624097n;
export const DOM_SEP__NOTE_OWNER = 1993614983n;

export type MerkleHasher = (left: Field, right: Field) => Field;

/** How a circuit derives a note's owner, commitment and nullifier. */
export interface NoteHasher {
	owner(privKey: Field): Field;
	noteCommitment(owner: Field, secret: Field): Field;
	nullifier(noteCommitment: Field, index: Field, privKey: Field): Field;
}

/** The hashes of one circuit, which uses a single hash function for all of them. */
export interface HashFamily {
	note: NoteHasher;
	merkle: MerkleHasher;
}

/** The circuits in circuits/, named after their hash family. */
export const CIRCUITS = ["poseidon2_tree", "sha256_tree", "keccak256_tree"] as const;
export type CircuitName = (typeof CIRCUITS)[number];

/** The hash family of `circuit`. Only Poseidon2 needs `api`; sha256 and keccak256 do not use bb.js. */
export function hashFamily(circuit: CircuitName, api: BarretenbergSync): HashFamily {
	switch (circuit) {
		case "poseidon2_tree":
			return { note: poseidon2NoteHasher(api), merkle: poseidon2MerkleHasher(api) };
		case "sha256_tree":
			return bytesHashFamily(sha256);
		case "keccak256_tree":
			return bytesHashFamily(keccak256);
	}
}

// Poseidon2, computed with bb.js.

export function poseidon2Hash(api: BarretenbergSync, inputs: Field[]): Field {
	return bytesToField(api.poseidon2Hash({ inputs: inputs.map(fieldToBytes) }).hash);
}

export function poseidon2HashWithSeparator(
	api: BarretenbergSync,
	inputs: Field[],
	separator: bigint
): Field {
	return poseidon2Hash(api, [toField(separator), ...inputs]);
}

/** Matches `merkle_hash` in circuits/shield/src/hashers/poseidon2.nr (Aztec's append-only tree node hash). */
export function poseidon2MerkleHasher(api: BarretenbergSync): MerkleHasher {
	return (left, right) =>
		poseidon2HashWithSeparator(api, [left, right], DOM_SEP__MERKLE_HASH);
}

/** Matches `note_owner`, `note_hash` and `note_nullifier` in circuits/shield/src/hashers/poseidon2.nr. */
export function poseidon2NoteHasher(api: BarretenbergSync): NoteHasher {
	return {
		owner: (privKey) => poseidon2HashWithSeparator(api, [privKey], DOM_SEP__NOTE_OWNER),
		noteCommitment: (owner, secret) =>
			poseidon2HashWithSeparator(api, [owner, secret], DOM_SEP__NOTE_HASH),
		nullifier: (noteCommitment, index, privKey) =>
			poseidon2HashWithSeparator(
				api,
				[noteCommitment, index, privKey],
				DOM_SEP__NOTE_NULLIFIER
			),
	};
}

// sha256 and keccak256, computed with node:crypto and @noble/hashes, independently of the
// Noir libraries the circuits use.

/** A hash function from bytes to a 32-byte digest. */
export type BytesHash = (bytes: Uint8Array) => Uint8Array;

export const sha256: BytesHash = (bytes) => createHash("sha256").update(bytes).digest();
export const keccak256: BytesHash = (bytes) => keccak_256(bytes);

/** The digest of `bytes` without its last byte, i.e. shifted right by 8 bits, as a field. */
export function hashToField(hash: BytesHash, bytes: Uint8Array): Field {
	return bytesToField(hash(bytes).subarray(0, 31));
}

/** `separator` as 4 big-endian bytes, then each field as 32 big-endian bytes, hashed to a field. */
export function hashWithSeparator(hash: BytesHash, inputs: Field[], separator: bigint): Field {
	const separatorBytes = Buffer.alloc(4);
	separatorBytes.writeUInt32BE(Number(separator));
	return hashToField(hash, Buffer.concat([separatorBytes, ...inputs.map(fieldToBytes)]));
}

/**
 * Matches the sha256 and keccak256 families in circuits/shield/src/hashers: the merkle node hash
 * is `hash(left || right) >> 8` with no separator, and the note owner, commitment and nullifier
 * use `hashWithSeparator`.
 */
export function bytesHashFamily(hash: BytesHash): HashFamily {
	return {
		note: {
			owner: (privKey) => hashWithSeparator(hash, [privKey], DOM_SEP__NOTE_OWNER),
			noteCommitment: (owner, secret) =>
				hashWithSeparator(hash, [owner, secret], DOM_SEP__NOTE_HASH),
			nullifier: (noteCommitment, index, privKey) =>
				hashWithSeparator(hash, [noteCommitment, index, privKey], DOM_SEP__NOTE_NULLIFIER),
		},
		merkle: (left, right) =>
			hashToField(hash, Buffer.concat([fieldToBytes(left), fieldToBytes(right)])),
	};
}
