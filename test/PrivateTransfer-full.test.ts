import { Barretenberg, BarretenbergSync, UltraHonkBackend } from "@aztec-foundation/bb.js";
import { Noir } from "@noir-lang/noir_js";
import { expect } from "chai";
import { buildMimc7 } from "circomlibjs";
import { toField } from "../utils/fields.js";
import { mimc7MerkleHasher, pedersenNoteHasher } from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";
import {
	circuitInputs,
	generateTestTransfers,
	loadCircuit,
	PUBLIC_INPUT,
	Transfer,
} from "../utils/test_helpers.js";

// Test wallet addresses
const TEST_ADDRESSES = [
	"0x70997970C51812dc3A010C7d01b50e0d17dc79C8", // sender
	"0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", // recipient
	"0x90F79bf6EB2c4f870365E785982E1f101E93b906", // recipient 2
];

const circuit = loadCircuit("mimc_tree");

describe("mimc_tree: private transfer with a MiMC merkle tree", () => {
	let api: Barretenberg;
	let bbSync: BarretenbergSync;
	let backend: UltraHonkBackend;
	let noir: Noir;
	let tree: MerkleTree;
	let transfers: Transfer[];

	before(async () => {
		api = await Barretenberg.new();
		bbSync = await BarretenbergSync.new();
		backend = new UltraHonkBackend(circuit.bytecode, api);
		noir = new Noir(circuit);

		transfers = generateTestTransfers(3, bbSync, pedersenNoteHasher(bbSync));
		tree = new MerkleTree(3, mimc7MerkleHasher(await buildMimc7()));
	});

	after(async () => {
		await api?.destroy();
		bbSync?.destroy();
	});

	it("should generate and verify a valid proof for the first transfer", async () => {
		tree.insert(transfers[0].note_commitment);

		const recipient = toField(TEST_ADDRESSES[1]);
		const { witness } = await noir.execute(circuitInputs(transfers[0], 0, tree, recipient));
		const proof = await backend.generateProof(witness);
		expect(await backend.verifyProof(proof)).to.be.true;

		// Test that altered recipient fails verification
		const publicInputs = [...proof.publicInputs];
		publicInputs[PUBLIC_INPUT.recipient] = toField(TEST_ADDRESSES[2]);
		expect(await backend.verifyProof({ proof: proof.proof, publicInputs })).to.be.false;
	});

	it("should generate and verify a valid proof for the second transfer", async () => {
		tree.insert(transfers[1].note_commitment);

		const recipient = toField(TEST_ADDRESSES[2]);
		const { witness } = await noir.execute(circuitInputs(transfers[1], 1, tree, recipient));
		const proof = await backend.generateProof(witness);
		expect(await backend.verifyProof(proof)).to.be.true;
	});
});
