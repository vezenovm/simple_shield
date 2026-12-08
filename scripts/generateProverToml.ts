// Regenerates circuits/<circuit>/Prover.toml for every circuit with a valid spend of the note at
// leaf 0, so that `nargo execute` works out of the box. Run with `yarn generate-prover-toml`.
import { writeFileSync } from "fs";
import path from "path";
import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { toField } from "../utils/fields.js";
import { CIRCUITS, CircuitName, hashFamily } from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";
import { circuitInputs, generateTestTransfers, toToml } from "../utils/test_helpers.js";

const RECIPIENT = toField("0x70997970c51812dc3a010c7d01b50e0d17dc79c8");
const SECRET = toField("0x1929ea3ab8d9106a899386883d9428f8256cfedb3c4f6b66bf4aa4d28a79988f");

function writeProverToml(circuit: CircuitName) {
	const hashes = hashFamily(circuit, api);
	const [transfer] = generateTestTransfers(1, api, hashes.note, [SECRET]);
	const tree = new MerkleTree(3, hashes.merkle);
	tree.insert(transfer.note_commitment);

	const file = path.resolve(import.meta.dirname, `../circuits/${circuit}/Prover.toml`);
	writeFileSync(file, toToml(circuitInputs(transfer, 0, tree, RECIPIENT)));
	console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

const api = await BarretenbergSync.new();
for (const circuit of CIRCUITS) writeProverToml(circuit);
api.destroy();
