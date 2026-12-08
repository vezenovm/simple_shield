import { readFileSync } from "fs";
import path from "path";
import type { CompiledCircuit, InputMap } from "@noir-lang/noir_js";
import { Field, randomField, toField } from "./fields.js";
import type { NoteHasher } from "./hashers.js";
import type { MerkleTree } from "./MerkleTree.js";

// Indices into a proof's public inputs: the circuits' `pub` parameters in declaration order,
// followed by the returned recipient.
export const PUBLIC_INPUT = { recipient: 0, note_root: 1, nullifierHash: 2, return: 3 };

/** Loads `circuits/target/<name>.json`, as written by `nargo compile` in the workspace. */
export function loadCircuit(name: string): CompiledCircuit {
	const artifact = path.resolve(import.meta.dirname, `../circuits/target/${name}.json`);
	return JSON.parse(readFileSync(artifact, "utf8"));
}

// "alice"
export const TEST_PRIV_KEY: Field = toField("0x616c696365");

export interface Transfer {
	sender_priv_key: Field;
	note_commitment: Field;
	secret: Field;
	nullifier: Field;
}

/**
 * Builds one note per transfer, where transfer `i` is meant for leaf `i` of the tree.
 * Pass `secrets` for reproducible notes; otherwise each secret is random.
 */
export function generateTestTransfers(
	numTransfers: number,
	noteHasher: NoteHasher,
	secrets: Field[] = []
): Transfer[] {
	const owner = noteHasher.owner(TEST_PRIV_KEY);
	return Array.from({ length: numTransfers }, (_, i) => {
		const secret = secrets[i] ?? randomField();
		const note_commitment = noteHasher.noteCommitment(owner, secret);
		const nullifier = noteHasher.nullifier(note_commitment, toField(i), TEST_PRIV_KEY);
		return { sender_priv_key: TEST_PRIV_KEY, note_commitment, secret, nullifier };
	});
}

/** `inputs` in the format of a `Prover.toml` file, which `nargo execute` reads. */
export function toToml(inputs: InputMap): string {
	const value = (v: unknown): string =>
		Array.isArray(v) ? `[\n${v.map((x) => `  ${value(x)}`).join(",\n")}\n]` : `"${v}"`;
	return Object.entries(inputs)
		.map(([key, v]) => `${key} = ${value(v)}`)
		.join("\n")
		.concat("\n");
}

/** The circuit inputs that spend `transfer`, stored at leaf `index` of `tree`, to `recipient`. */
export function circuitInputs(
	transfer: Transfer,
	index: number,
	tree: MerkleTree,
	recipient: Field
): InputMap {
	return {
		recipient,
		priv_key: transfer.sender_priv_key,
		note_root: tree.root(),
		index,
		note_hash_path: tree.proof(index).pathElements,
		secret: transfer.secret,
		nullifierHash: transfer.nullifier,
	};
}
