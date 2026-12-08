import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { expect } from "chai";
import { toField } from "../utils/fields.js";
import {
	bytesHashFamily,
	keccak256,
	MerkleHasher,
	poseidon2MerkleHasher,
	sha256,
} from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";

/** The root of a depth-4 tree over the leaves 1 to 16. */
function rootOfOneToSixteen(hasher: MerkleHasher): string {
	const tree = new MerkleTree(4, hasher, toField(0));
	for (let i = 1; i <= 16; i++) tree.insert(toField(i));
	return tree.root();
}

describe("MerkleTree", () => {
	let bbSync: BarretenbergSync;

	before(async () => {
		bbSync = await BarretenbergSync.new();
	});

	after(() => {
		bbSync?.destroy();
	});

	// The same roots as `merkle_hash_matches_aztec` in circuits/shield/src/hashers/poseidon2.nr,
	// taken from `test_merkle_roots_match_typescript` in Aztec's `types/src/merkle_tree/root.nr`.
	it("should compute the same Poseidon2 roots as Aztec", () => {
		const tree = new MerkleTree(4, poseidon2MerkleHasher(bbSync), toField(0));
		expect(tree.root()).to.equal(
			"0x1e20ad4181460cbfdc74ca773502c59b890f184efe300ebad895956d318422da"
		);

		expect(rootOfOneToSixteen(poseidon2MerkleHasher(bbSync))).to.equal(
			"0x2bc86dba04dfdd6352c3b1c66b2300445964e2888aa52fdb023d2e645a3d3399"
		);
	});

	// The same root as `merkle_hash_matches_aztec` in circuits/shield/src/hashers/sha256.nr, from
	// the same Aztec test.
	it("should compute the same sha256 root as Aztec", () => {
		expect(rootOfOneToSixteen(bytesHashFamily(sha256).merkle)).to.equal(
			"0x00b007869b8a5e2a9b3b580a318e702cea04b2f5438f2e26743f545e4d1ecbdb"
		);
	});

	// The same root as `merkle_hash_matches_reference_root` in
	// circuits/shield/src/hashers/keccak256.nr, which was computed with OpenSSL's and Foundry's
	// keccak256.
	it("should compute the reference keccak256 root", () => {
		expect(rootOfOneToSixteen(bytesHashFamily(keccak256).merkle)).to.equal(
			"0x0033fbab26495e60b2a78f73c22642ecbd2568dac71738febddd3106a3162107"
		);
	});

	it("should hash sha256 and keccak256 nodes as digest >> 8", () => {
		const left = toField(1);
		const right = toField(2);
		const preimage = Buffer.concat([
			Buffer.from(left.slice(2), "hex"),
			Buffer.from(right.slice(2), "hex"),
		]);
		for (const hash of [sha256, keccak256]) {
			const digest = BigInt("0x" + Buffer.from(hash(preimage)).toString("hex"));
			expect(bytesHashFamily(hash).merkle(left, right)).to.equal(toField(digest >> 8n));
		}
	});

	it("should refuse leaves outside the tree", () => {
		const tree = new MerkleTree(1, poseidon2MerkleHasher(bbSync));
		tree.insert(toField(1));
		tree.insert(toField(2));
		expect(() => tree.insert(toField(3))).to.throw("outside a tree of depth 1");
		expect(() => tree.update(2, toField(3), true)).to.throw("outside a tree of depth 1");
	});
});
