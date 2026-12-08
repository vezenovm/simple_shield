import { Barretenberg, BarretenbergSync, ProofData, UltraHonkBackend } from "@aztec-foundation/bb.js";
import { InputMap, Noir } from "@noir-lang/noir_js";
import { expect } from "chai";
import { randomField, toField } from "../utils/fields.js";
import { CIRCUITS, HashFamily, hashFamily } from "../utils/hashers.js";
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
	"0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", // extra recipient
];

// The same tests run against every circuit; only the hash family differs.
for (const circuitName of CIRCUITS) {
	describe(`${circuitName}: private transfer`, () => {
		const circuit = loadCircuit(circuitName);
		const recipient = toField(TEST_ADDRESSES[1]);
		let api: Barretenberg;
		let bbSync: BarretenbergSync;
		let backend: UltraHonkBackend;
		let noir: Noir;
		let hashes: HashFamily;
		let tree: MerkleTree;
		let transfers: Transfer[];

		before(async () => {
			api = await Barretenberg.new();
			bbSync = await BarretenbergSync.new();
			backend = new UltraHonkBackend(circuit.bytecode, api);
			noir = new Noir(circuit);
			hashes = hashFamily(circuitName, bbSync);

			tree = new MerkleTree(3, hashes.merkle);
			transfers = generateTestTransfers(3, hashes.note);
			for (const transfer of transfers) tree.insert(transfer.note_commitment);
		});

		after(async () => {
			await api?.destroy();
			bbSync?.destroy();
		});

		async function prove(index: number): Promise<ProofData> {
			const inputs = circuitInputs(transfers[index], index, tree, recipient);
			const { witness } = await noir.execute(inputs);
			return backend.generateProof(witness);
		}

		for (const index of [0, 1, 2]) {
			it(`should verify proof for merkle tree insert ${index}`, async () => {
				const proof = await prove(index);
				expect(proof.publicInputs[PUBLIC_INPUT.recipient]).to.equal(recipient);
				expect(proof.publicInputs[PUBLIC_INPUT.note_root]).to.equal(tree.root());
				expect(proof.publicInputs[PUBLIC_INPUT.nullifierHash]).to.equal(
					transfers[index].nullifier
				);
				expect(proof.publicInputs[PUBLIC_INPUT.return]).to.equal(recipient);
				expect(proof.publicInputs).to.have.length(4);
				expect(await backend.verifyProof(proof)).to.be.true;
			});
		}

		it("should fail verification when a public input is altered", async () => {
			const proof = await prove(0);
			const tampered = (index: number, value: string): ProofData => {
				const publicInputs = [...proof.publicInputs];
				publicInputs[index] = value;
				return { proof: proof.proof, publicInputs };
			};

			const fakeRecipient = toField(TEST_ADDRESSES[3]);
			expect(await backend.verifyProof(tampered(PUBLIC_INPUT.recipient, fakeRecipient))).to
				.be.false;
			expect(await backend.verifyProof(tampered(PUBLIC_INPUT.return, fakeRecipient))).to.be
				.false;
			expect(await backend.verifyProof(tampered(PUBLIC_INPUT.nullifierHash, randomField())))
				.to.be.false;
			expect(await backend.verifyProof(tampered(PUBLIC_INPUT.note_root, randomField()))).to.be
				.false;
		});

		async function expectExecutionFailure(inputs: InputMap, message: string) {
			let error: unknown;
			try {
				await noir.execute(inputs);
			} catch (e) {
				error = e;
			}
			expect(error, "execution should fail").to.be.instanceOf(Error);
			expect((error as Error).message).to.equal(`Circuit execution failed: ${message}`);
		}

		it("should not produce a witness for a nullifier that does not match the note", async () => {
			const inputs = circuitInputs(transfers[0], 0, tree, recipient);
			inputs.nullifierHash = transfers[1].nullifier;
			await expectExecutionFailure(inputs, "nullifier does not match the note");
		});

		// Leaf 8 would be leaf 0 again if the circuit kept only the index's low bits, and the
		// note would get a second nullifier.
		it("should not produce a witness for an index outside the tree", async () => {
			const inputs = circuitInputs(transfers[0], 0, tree, recipient);
			inputs.index = 8;
			inputs.nullifierHash = hashes.note.nullifier(
				transfers[0].note_commitment,
				toField(8),
				transfers[0].sender_priv_key
			);
			await expectExecutionFailure(inputs, "Field failed to decompose into specified 3 limbs");
		});

		// Someone who learns a note's secret still cannot spend it without its private key.
		it("should not produce a witness for another private key", async () => {
			const inputs = circuitInputs(transfers[0], 0, tree, recipient);
			const otherKey = randomField();
			inputs.priv_key = otherKey;
			inputs.nullifierHash = hashes.note.nullifier(
				hashes.note.noteCommitment(hashes.note.owner(otherKey), transfers[0].secret),
				toField(0),
				otherKey
			);
			await expectExecutionFailure(inputs, "note is not in the tree");
		});

		it("should not produce a witness for a note that is not in the tree", async () => {
			const [outsider] = generateTestTransfers(1, hashes.note);
			await expectExecutionFailure(
				circuitInputs(outsider, 0, tree, recipient),
				"note is not in the tree"
			);
		});
	});
}
