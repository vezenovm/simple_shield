// Regenerates circuits/<circuit>/Prover.toml with a valid spend of the note at leaf 0, so that
// `nargo execute` works out of the box. Run with `yarn generate-prover-toml`.
import { writeFileSync } from "fs";
import path from "path";
import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { buildMimc7 } from "circomlibjs";
import type { InputMap } from "@noir-lang/noir_js";
import { toField } from "../utils/fields.js";
import {
	MerkleHasher,
	mimc7MerkleHasher,
	NoteHasher,
	pedersenNoteHasher,
	poseidon2MerkleHasher,
	poseidon2NoteHasher,
} from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";
import { circuitInputs, generateTestTransfers } from "../utils/test_helpers.js";

const RECIPIENT = toField("0x70997970c51812dc3a010c7d01b50e0d17dc79c8");
const SECRET = toField("0x1929ea3ab8d9106a899386883d9428f8256cfedb3c4f6b66bf4aa4d28a79988f");

function toToml(inputs: InputMap): string {
	const value = (v: unknown): string =>
		Array.isArray(v) ? `[\n${v.map((x) => `  ${value(x)}`).join(",\n")}\n]` : `"${v}"`;
	return Object.entries(inputs)
		.map(([key, v]) => `${key} = ${value(v)}`)
		.join("\n")
		.concat("\n");
}

function writeProverToml(circuit: string, noteHasher: NoteHasher, merkleHasher: MerkleHasher) {
	const [transfer] = generateTestTransfers(1, api, noteHasher, [SECRET]);
	const tree = new MerkleTree(3, merkleHasher);
	tree.insert(transfer.note_commitment);

	const file = path.resolve(import.meta.dirname, `../circuits/${circuit}/Prover.toml`);
	writeFileSync(file, toToml(circuitInputs(transfer, 0, tree, RECIPIENT)));
	console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

const api = await BarretenbergSync.new();
writeProverToml("poseidon2_tree", poseidon2NoteHasher(api), poseidon2MerkleHasher(api));
writeProverToml("mimc_tree", pedersenNoteHasher(api), mimc7MerkleHasher(await buildMimc7()));
api.destroy();
