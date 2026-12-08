import { randomBytes } from "crypto";
import { BN254_FR_MODULUS } from "@aztec-foundation/bb.js";

/** A BN254 scalar field element as a 0x-prefixed, 32-byte, big-endian hex string. */
export type Field = string;

export function toField(value: bigint | number | string): Field {
	const n = BigInt(value);
	if (n < 0n || n >= BN254_FR_MODULUS) {
		throw new Error(`${value} is not a BN254 field element`);
	}
	return "0x" + n.toString(16).padStart(64, "0");
}

export function fieldToBytes(field: Field): Uint8Array {
	return Buffer.from(toField(field).slice(2), "hex");
}

export function bytesToField(bytes: Uint8Array): Field {
	return toField("0x" + Buffer.from(bytes).toString("hex"));
}

export function randomField(): Field {
	return toField(BigInt("0x" + randomBytes(32).toString("hex")) % BN254_FR_MODULUS);
}
