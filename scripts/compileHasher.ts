import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { mimc7Contract as mimcContract } from "circomlibjs";

// Writes the MiMC7 hasher contract that mirrors circuits/mimc_tree's merkle hash, for use
// by an on-chain merkle tree.
const outputDir = path.join(import.meta.dirname, "..", "build");

mkdirSync(outputDir, { recursive: true });
writeFileSync(
	path.join(outputDir, "Hasher.json"),
	JSON.stringify({
		contractName: "Hasher",
		abi: mimcContract.abi,
		bytecode: mimcContract.createCode("mimc", 91),
	})
);
