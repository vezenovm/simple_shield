import { BarretenbergSync } from "@aztec-foundation/bb.js";
import type { Mimc7 } from "circomlibjs";
import { bytesToField, Field, fieldToBytes, toField } from "./fields.js";

// Domain separators used by circuits/poseidon2_tree, taken from Aztec's protocol constants.
export const DOM_SEP__NOTE_HASH = 116501019n;
export const DOM_SEP__NOTE_NULLIFIER = 50789342n;
export const DOM_SEP__MERKLE_HASH = 2982624097n;

export type MerkleHasher = (left: Field, right: Field) => Field;

/** How a circuit derives a note's commitment and nullifier. */
export interface NoteHasher {
	noteCommitment(pubkeyX: Field, pubkeyY: Field, secret: Field): Field;
	nullifier(noteCommitment: Field, index: Field, privKey: Field): Field;
}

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

export function pedersenHash(api: BarretenbergSync, inputs: Field[]): Field {
	return bytesToField(
		api.pedersenHash({ inputs: inputs.map(fieldToBytes), hashIndex: 0 }).hash
	);
}

/** Matches `merkle_hash` in circuits/poseidon2_tree (Aztec's append-only tree node hash). */
export function poseidon2MerkleHasher(api: BarretenbergSync): MerkleHasher {
	return (left, right) =>
		poseidon2HashWithSeparator(api, [left, right], DOM_SEP__MERKLE_HASH);
}

/** Matches `mimc::mimc_bn254` in circuits/mimc_tree. */
export function mimc7MerkleHasher(mimc7: Mimc7): MerkleHasher {
	return (left, right) =>
		toField("0x" + mimc7.F.toString(mimc7.multiHash([left, right]), 16));
}

/** Note hashing used by circuits/poseidon2_tree. */
export function poseidon2NoteHasher(api: BarretenbergSync): NoteHasher {
	return {
		noteCommitment: (pubkeyX, pubkeyY, secret) =>
			poseidon2HashWithSeparator(api, [pubkeyX, pubkeyY, secret], DOM_SEP__NOTE_HASH),
		nullifier: (noteCommitment, index, privKey) =>
			poseidon2HashWithSeparator(
				api,
				[noteCommitment, index, privKey],
				DOM_SEP__NOTE_NULLIFIER
			),
	};
}

/** Note hashing used by circuits/mimc_tree. */
export function pedersenNoteHasher(api: BarretenbergSync): NoteHasher {
	return {
		noteCommitment: (pubkeyX, pubkeyY, secret) =>
			pedersenHash(api, [pubkeyX, pubkeyY, secret]),
		nullifier: (noteCommitment, index, privKey) =>
			pedersenHash(api, [noteCommitment, index, privKey]),
	};
}
