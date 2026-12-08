import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { expect } from "chai";
import { toField } from "../utils/fields.js";
import { poseidon2MerkleHasher } from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";

describe("MerkleTree", () => {
	let bbSync: BarretenbergSync;

	before(async () => {
		bbSync = await BarretenbergSync.new();
	});

	after(() => {
		bbSync?.destroy();
	});

	// The same roots as `merkle_hash_matches_aztec` in circuits/poseidon2_tree, taken from
	// `test_merkle_roots_match_typescript` in Aztec's `types/src/merkle_tree/root.nr`.
	it("should compute the same Poseidon2 roots as Aztec", () => {
		const tree = new MerkleTree(4, poseidon2MerkleHasher(bbSync), toField(0));
		expect(tree.root()).to.equal(
			"0x1e20ad4181460cbfdc74ca773502c59b890f184efe300ebad895956d318422da"
		);

		for (let i = 1; i <= 16; i++) tree.insert(toField(i));
		expect(tree.root()).to.equal(
			"0x2bc86dba04dfdd6352c3b1c66b2300445964e2888aa52fdb023d2e645a3d3399"
		);
	});

	it("should refuse leaves outside the tree", () => {
		const tree = new MerkleTree(1, poseidon2MerkleHasher(bbSync));
		tree.insert(toField(1));
		tree.insert(toField(2));
		expect(() => tree.insert(toField(3))).to.throw("outside a tree of depth 1");
		expect(() => tree.update(2, toField(3), true)).to.throw("outside a tree of depth 1");
	});
});
