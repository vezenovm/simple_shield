import { BarretenbergSync } from "@aztec-foundation/bb.js";
import { expect } from "chai";
import { toField } from "../utils/fields.js";
import {
	DOM_SEP__MERKLE_HASH,
	DOM_SEP__NOTE_HASH,
	DOM_SEP__NOTE_NULLIFIER,
	DOM_SEP__NOTE_OWNER,
	poseidon2Hash,
} from "../utils/hashers.js";

describe("domain separators", () => {
	let bbSync: BarretenbergSync;

	before(async () => {
		bbSync = await BarretenbergSync.new();
	});

	after(() => {
		bbSync?.destroy();
	});

	// Aztec derives each separator from its name (`hashed_values_match_derived` in its `types`
	// crate, `types/src/constants_tests.nr`): `poseidon2_hash_bytes("az_dom_sep__<name>") as u32`,
	// where `poseidon2_hash_bytes` packs the bytes into 31-byte little-endian chunks and hashes
	// the chunks with Poseidon2.
	function separator(name: string): bigint {
		const bytes = Buffer.from(name, "utf8");
		const chunks = [];
		for (let i = 0; i < bytes.length; i += 31) {
			const chunk = Buffer.from(bytes.subarray(i, i + 31)).reverse();
			chunks.push(toField("0x" + chunk.toString("hex")));
		}
		return BigInt(poseidon2Hash(bbSync, chunks)) & 0xffffffffn;
	}

	it("should derive Aztec's separators from their names", () => {
		expect(separator("az_dom_sep__note_hash")).to.equal(DOM_SEP__NOTE_HASH);
		expect(separator("az_dom_sep__note_nullifier")).to.equal(DOM_SEP__NOTE_NULLIFIER);
		expect(separator("az_dom_sep__merkle_hash")).to.equal(DOM_SEP__MERKLE_HASH);
	});

	it("should derive DOM_SEP__NOTE_OWNER the same way, under this repository's prefix", () => {
		expect(separator("simple_shield_dom_sep__note_owner")).to.equal(DOM_SEP__NOTE_OWNER);
		expect(
			new Set([DOM_SEP__NOTE_HASH, DOM_SEP__NOTE_NULLIFIER, DOM_SEP__MERKLE_HASH, DOM_SEP__NOTE_OWNER])
		).to.have.length(4);
	});
});
