// Benchmarks the circuits and prints the results as markdown tables. Run with `yarn bench`.
//
// It measures two kinds of circuit for each hash family:
// - the shipped spend circuits (circuits/<hash>_tree), with their depth-3 tree, and
// - tree-only circuits, generated under target/bench, that check a depth-32 merkle path
//   with the same node hash and nothing else.
//
// For each circuit it reports the ACIR opcodes and UltraHonk gates (`bb gates`), the size of a
// proof, and the median time to prove with a verification key computed once beforehand, both with
// the native `bb` CLI (`bb write_vk`, then `bb prove -k`) and with bb.js on its WASM backend. In
// Node, bb.js otherwise runs the native `bb` it bundles, which is what the first timing already
// measures. After timing, one proof from each prover is verified.
//
// Environment variables:
//   BB          the bb binary to run (default: `bb` on PATH)
//   BENCH_RUNS  timed runs per measurement, each after one untimed warm-up run (default: 5)
import { execFileSync } from "child_process";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { performance } from "perf_hooks";
import { gunzipSync } from "zlib";
import {
	Barretenberg,
	BackendType,
	BarretenbergSync,
	UltraHonkBackend,
} from "@aztec-foundation/bb.js";
import { CompiledCircuit, InputMap, Noir } from "@noir-lang/noir_js";
import { toField } from "../utils/fields.js";
import { CIRCUITS, CircuitName, hashFamily } from "../utils/hashers.js";
import { MerkleTree } from "../utils/MerkleTree.js";
import { circuitInputs, generateTestTransfers } from "../utils/test_helpers.js";

const BB = process.env.BB ?? "bb";
const RUNS = Number(process.env.BENCH_RUNS ?? 5);
if (!Number.isInteger(RUNS) || RUNS < 1) {
	throw new Error(`BENCH_RUNS must be a positive integer, not ${process.env.BENCH_RUNS}`);
}
const TREE_ONLY_DEPTH = 32;
// The proofs that a Solidity verifier from `bb write_solidity_verifier` checks: zero-knowledge,
// with a keccak256 transcript. `evm-no-zk` proofs would not hide the private key and secret.
const VERIFIER_TARGET = "evm";
const TARGET_ARGS = ["-t", VERIFIER_TARGET];
// The proof settings bb.js uses for VERIFIER_TARGET. `measure` checks a bb.js proof made with them
// against bb.js's own `verifyProof` for VERIFIER_TARGET, which fails if they do not match.
const BB_JS_SETTINGS = {
	ipaAccumulation: false,
	oracleHashType: "keccak",
	disableZk: false,
	optimizedSolidityVerifier: false,
};

const ROOT = path.resolve(import.meta.dirname, "..");
const CIRCUITS_DIR = path.join(ROOT, "circuits");
// Outside circuits/, so that nargo does not take the generated crates for workspace members.
const BENCH_DIR = path.join(ROOT, "target", "bench");

interface Benchmark {
	label: string;
	circuit: CompiledCircuit;
	// The compiled circuit on disk, for the bb CLI.
	artifact: string;
	inputs: InputMap;
	acirOpcodes: number;
	gates: number;
}

interface Measurement {
	proofBytes: number;
	nativeMs: number;
	// A failure message instead of a time if bb.js could not prove the circuit.
	bbJsMs: number | string;
}

function run(command: string, args: string[], cwd = ROOT): string {
	return execFileSync(command, args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
		maxBuffer: 1 << 28,
	});
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Runs `f` once to warm up, then `RUNS` times, and returns the median time in milliseconds. */
async function medianTime(f: () => unknown): Promise<number> {
	await f();
	const times: number[] = [];
	for (let i = 0; i < RUNS; i++) {
		const start = performance.now();
		await f();
		times.push(performance.now() - start);
	}
	return median(times);
}

/** Writes and compiles a circuit that only checks a merkle path, with `circuit`'s node hash. */
function treeOnlyCircuit(circuit: CircuitName, depth: number): string {
	const hash = circuit.replace(/_tree$/, "");
	const name = `${hash}_tree_only_${depth}`;
	const dir = path.join(BENCH_DIR, name);
	mkdirSync(path.join(dir, "src"), { recursive: true });
	writeFileSync(
		path.join(dir, "Nargo.toml"),
		`[package]
name = "${name}"
type = "bin"
authors = [""]

[dependencies]
shield = { path = "${path.relative(dir, path.join(CIRCUITS_DIR, "shield"))}" }
`
	);
	writeFileSync(
		path.join(dir, "src", "main.nr"),
		`use shield::hashers::${hash}::merkle_hash;

fn main(leaf: Field, index: Field, sibling_path: [Field; ${depth}], root: pub Field) {
    let computed_root =
        shield::root_from_sibling_path_with_hasher(leaf, index, sibling_path, merkle_hash);
    assert_eq(computed_root, root);
}
`
	);
	run("nargo", ["compile", "--program-dir", dir]);
	return path.join(dir, "target", `${name}.json`);
}

function benchmark(
	label: string,
	artifact: string,
	inputs: InputMap
): Benchmark {
	const circuit: CompiledCircuit = JSON.parse(readFileSync(artifact, "utf8"));
	const [{ acir_opcodes, circuit_size }] = JSON.parse(
		run(BB, ["gates", "-b", artifact, ...TARGET_ARGS])
	).functions;
	return { label, circuit, artifact, inputs, acirOpcodes: acir_opcodes, gates: circuit_size };
}

async function measure(benchmark: Benchmark, wasmApi: Barretenberg): Promise<Measurement> {
	const dir = path.join(BENCH_DIR, "proofs", benchmark.label);
	mkdirSync(dir, { recursive: true });
	const { witness } = await new Noir(benchmark.circuit).execute(benchmark.inputs);
	const witnessFile = path.join(dir, "witness.gz");
	writeFileSync(witnessFile, witness);

	const vk = path.join(dir, "vk");
	run(BB, ["write_vk", "-b", benchmark.artifact, "-o", dir, ...TARGET_ARGS]);
	const nativeMs = await medianTime(() =>
		run(BB, ["prove", "-b", benchmark.artifact, "-w", witnessFile, "-k", vk, "-o", dir, ...TARGET_ARGS])
	);
	const proofFiles = ["-p", path.join(dir, "proof"), "-i", path.join(dir, "public_inputs")];
	run(BB, ["verify", "-k", vk, ...proofFiles, ...TARGET_ARGS]);
	const proofBytes = readFileSync(path.join(dir, "proof")).length;

	// `UltraHonkBackend.generateProof` passes no verification key, so bb.js would compute one on
	// every proof. Like `bb prove -k`, prove with a key computed once instead, through the API that
	// `generateProof` calls.
	let bbJsMs: number | string;
	try {
		const backend = new UltraHonkBackend(benchmark.circuit.bytecode, wasmApi);
		const options = { verifierTarget: VERIFIER_TARGET } as const;
		const circuit = {
			name: benchmark.label,
			bytecode: gunzipSync(Buffer.from(benchmark.circuit.bytecode, "base64")),
			verificationKey: await backend.getVerificationKey(options),
		};
		const witnessBytes = gunzipSync(witness);
		const prove = () =>
			wasmApi.circuitProve({ witness: witnessBytes, circuit, settings: BB_JS_SETTINGS });
		bbJsMs = await medianTime(prove);
		const { proof, publicInputs } = await prove();
		const proofData = {
			proof: Buffer.concat(proof),
			publicInputs: publicInputs.map((input) => "0x" + Buffer.from(input).toString("hex")),
		};
		if (!(await backend.verifyProof(proofData, options))) {
			throw new Error("proof did not verify");
		}
		if (proofData.proof.length !== proofBytes) {
			throw new Error(`proof has ${proofData.proof.length} bytes, native bb's ${proofBytes}`);
		}
	} catch (e) {
		bbJsMs = `failed: ${(e as Error).message.split("\n")[0]}`;
	}
	return { proofBytes, nativeMs, bbJsMs };
}

function formatTime(ms: number | string): string {
	if (typeof ms === "string") return ms;
	return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

function table(title: string, firstColumn: string, rows: [Benchmark, Measurement][]): string {
	const count = (n: number) => n.toLocaleString("en-US");
	return [
		`### ${title}`,
		"",
		`| ${firstColumn} | ACIR opcodes | UltraHonk gates | Proof size | Native prove (\`bb prove -k\`) | bb.js prove (WASM) |`,
		"| --- | ---: | ---: | ---: | ---: | ---: |",
		...rows.map(
			([b, m]) =>
				`| \`${b.label}\` | ${count(b.acirOpcodes)} | ${count(b.gates)} | ${count(m.proofBytes)} B | ${formatTime(m.nativeMs)} | ${formatTime(m.bbJsMs)} |`
		),
	].join("\n");
}

function environment(wasmThreads: number): string {
	const bbJsVersion = JSON.parse(
		readFileSync(path.join(ROOT, "node_modules/@aztec-foundation/bb.js/package.json"), "utf8")
	).version;
	const cpus = os.cpus();
	return [
		`- Machine: ${cpus[0].model}, ${cpus.length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GiB, ${os.type()} ${os.release()} (${process.arch})`,
		`- nargo ${run("nargo", ["--version"]).split("\n")[0].replace("nargo version = ", "")}, native bb ${run(BB, ["--version"]).trim()}, bb.js ${bbJsVersion} (WASM, ${wasmThreads} threads), Node ${process.version}`,
		`- Median of ${RUNS} runs after a warm-up run; verifier target \`${VERIFIER_TARGET}\``,
	].join("\n");
}

console.error("compiling circuits...");
run("nargo", ["compile", "--workspace"], CIRCUITS_DIR);

const bbSync = await BarretenbergSync.new();
const spends: Benchmark[] = [];
const treeOnly: Benchmark[] = [];
for (const circuit of CIRCUITS) {
	const hashes = hashFamily(circuit, bbSync);

	// A spend of the note at leaf 0.
	const [transfer] = generateTestTransfers(1, bbSync, hashes.note, [toField(1)]);
	const tree = new MerkleTree(3, hashes.merkle);
	tree.insert(transfer.note_commitment);
	spends.push(
		benchmark(
			circuit,
			path.join(CIRCUITS_DIR, "target", `${circuit}.json`),
			circuitInputs(transfer, 0, tree, toField(1))
		)
	);

	const deepTree = new MerkleTree(TREE_ONLY_DEPTH, hashes.merkle);
	deepTree.insert(toField(42));
	treeOnly.push(
		benchmark(circuit.replace(/_tree$/, ""), treeOnlyCircuit(circuit, TREE_ONLY_DEPTH), {
			leaf: toField(42),
			index: 0,
			sibling_path: deepTree.proof(0).pathElements,
			root: deepTree.root(),
		})
	);
}
bbSync.destroy();

// bb.js loads the SRS of its WASM backend once, so it must fit the largest circuit. bb.js caps
// WASM proving at 32 threads.
const srsSize = 2 ** Math.ceil(Math.log2(Math.max(...[...spends, ...treeOnly].map((b) => b.gates))));
const wasmThreads = Math.min(os.cpus().length, 32);
const wasmApi = await Barretenberg.new({
	backend: BackendType.Wasm,
	threads: wasmThreads,
	srsSize,
});
const results: [Benchmark, Measurement][][] = [];
for (const benchmarks of [spends, treeOnly]) {
	const rows: [Benchmark, Measurement][] = [];
	for (const b of benchmarks) {
		console.error(`benchmarking ${b.label}...`);
		rows.push([b, await measure(b, wasmApi)]);
	}
	results.push(rows);
}
await wasmApi.destroy();

console.log(
	[
		environment(wasmThreads),
		table("Spend circuits (depth 3)", "Circuit", results[0]),
		table(`Tree only (depth ${TREE_ONLY_DEPTH})`, "Node hash", results[1]),
	].join("\n\n")
);
