# simple_shield
Basic Noir private proof of membership

## Requirements

- [Noir](https://noir-lang.org/docs/getting_started/quick_start) `nargo` 1.0.0, installed with `noirup -v 1.0.0`.
- [Node.js](https://nodejs.org) 22.12 or later and [yarn](https://classic.yarnpkg.com/lang/en/docs/install/) 1.x for the TypeScript tests.
- Optional: Barretenberg's `bb` 6.x CLI (`bbup -v 6.1.0`) to prove and verify from the command line, and to run `yarn bench`. The TypeScript tests use [bb.js](https://www.npmjs.com/package/@aztec-foundation/bb.js), which ships its own Barretenberg.

## Circuits

The Noir workspace in `circuits/` holds three circuits. Each proves that the prover knows the private key and secret of a note whose commitment is a leaf of a depth-3 merkle tree with a public root, and that the public nullifier was derived from that note. The recipient is a public input, so a proof cannot be reused to pay someone else.

The circuits have the same inputs and public inputs, in the same order, and each returns the recipient. They differ only in their hash function, which each uses for everything: the note commitment, the nullifier and the merkle tree.

- `poseidon2_tree` hashes with Poseidon2. The tree hashes its nodes the way Aztec's append-only trees do (`merkle_hash` and `root_from_sibling_path` in the `types` crate of [Aztec's protocol circuits](https://github.com/AztecProtocol/aztec-packages/tree/v6.1.0/noir-projects/fnd/noir-protocol-circuits)), and each hash takes its own domain separator. Its tests check the tree against reference roots from Aztec's own tests.
- `sha256_tree` hashes with sha256, following Aztec's sha256 helpers in the same crate. A tree node is `sha_merkle_hash` (`accumulate_sha256`): the sha256 of the left and right nodes as 32 big-endian bytes each, truncated to its first 31 bytes (the digest shifted right by 8 bits) so that it fits in a field. The note commitment and nullifier follow `accumulate_sha256_with_separator`: a 4-byte big-endian separator, then 32 big-endian bytes per field, with the same separators as `poseidon2_tree`. Its tests check the tree against Aztec's sha256 reference root.
- `keccak256_tree` is the same construction with Ethereum's keccak256 (not SHA3-256). Aztec has no keccak256 tree, so its tests check against a reference root computed with OpenSSL's and Foundry's keccak256.

Poseidon2 is cheap to prove, but it is a young algebraic design. sha256 and keccak256 have a much longer record of cryptanalysis, and they are cheap on the EVM, where sha256 is a precompile and keccak256 an opcode. `sha256_tree` and `keccak256_tree` are the on-chain counterparts of `poseidon2_tree`: a contract can keep the note tree itself. The proof system is the same for all three and is not post-quantum: UltraHonk with KZG commitments on BN254.

### Keeping the tree on-chain

A contract computes the node hash of `sha256_tree` and `keccak256_tree`, for `uint256` (or `bytes32`) `left` and `right`, as:

```solidity
uint256(sha256(abi.encodePacked(left, right))) >> 8    // sha256_tree
uint256(keccak256(abi.encodePacked(left, right))) >> 8 // keccak256_tree
```

Like Aztec's `sha_merkle_hash`, the node hash takes no separator. Its 64-byte preimage cannot be mistaken for the 100-byte preimage of a note commitment or nullifier, which carry their own separators.

To reproduce the roots of the TypeScript tree (`utils/MerkleTree.ts`), a contract must also fill empty leaves with the same value, `0x18d85f3de6dcd78b6ffbf5d8374433a5528d8e3bf2100df0b7bb43a4c59ebd63` (`sha256("simple_shield")`), and hash empty subtrees from it. With zero leaves instead, its roots differ as soon as the tree is not full.

### Layout

The spend logic lives in the `shield` library crate (`circuits/shield`). `shield::spend` takes the hash functions as arguments, the way Aztec's `root_from_sibling_path_with_hasher` does, and `shield::hashers` holds the three hash families. Each circuit is a `main` that passes one family to `shield::spend`.

## Benchmarks

`yarn bench` compiles the circuits and prints a markdown table for the depth-3 spend circuits, and one for circuits that only check a depth-32 merkle path with each node hash. It reports:

- ACIR opcodes and UltraHonk gates, from `bb gates`.
- The median time of native `bb prove -k`, given a verification key that `bb write_vk` wrote once beforehand. It includes starting `bb` and loading its SRS.
- The median time to prove with bb.js on its WASM backend, which is what a browser runs, also with a verification key computed once. In Node, bb.js otherwise runs the native `bb` it bundles, and so do the tests. `UltraHonkBackend.generateProof` takes no verification key and computes one on every call. Here that added about 25% for `sha256_tree` and about 10% for the depth-32 keccak256 tree.

It needs `nargo` and `bb` on `PATH`; set `BB` to pick another `bb` binary and `BENCH_RUNS` for the number of timed runs (5 by default). CI does not run it.

Results:

- Machine: Apple M4 Pro, 14 cores, 48 GiB, Darwin 24.6.0 (arm64)
- nargo 1.0.0, native bb 6.1.0, bb.js 6.1.0 (WASM, 14 threads), Node v24.22.3
- Median of 5 runs after a warm-up run; verifier target `noir-recursive`

### Spend circuits (depth 3)

| Circuit | ACIR opcodes | UltraHonk gates | Native prove (`bb prove -k`) | bb.js prove (WASM) |
| --- | ---: | ---: | ---: | ---: |
| `poseidon2_tree` | 43 | 3,922 | 54 ms | 60 ms |
| `sha256_tree` | 5,976 | 48,710 | 217 ms | 284 ms |
| `keccak256_tree` | 5,764 | 95,291 | 440 ms | 816 ms |

### Tree only (depth 32)

| Node hash | ACIR opcodes | UltraHonk gates | Native prove (`bb prove -k`) | bb.js prove (WASM) |
| --- | ---: | ---: | ---: | ---: |
| `poseidon2` | 197 | 2,528 | 58 ms | 60 ms |
| `sha256` | 32,132 | 287,207 | 863 ms | 1.29 s |
| `keccak256` | 30,851 | 584,693 | 2.30 s | 4.73 s |

Repeated runs on this machine agree within 8%.

sha256 and keccak256 cost far more than Poseidon2 to prove: about 9,000 gates per sha256 node hash (a 64-byte input takes two compression rounds once padded) and about 18,000 per keccak256 node hash (one permutation), against under 80 for Poseidon2. Proving a depth-32 sha256 path still takes just under a second natively. On the EVM the order flips: Poseidon2 has no precompile, while hashing 64 bytes costs 42 gas with `KECCAK256` and 84 gas, plus the call, with the sha256 precompile.

## Development

Install the packages from the repository root:

```shell
yarn install
```

Run the `nargo` and `bb` commands in this section from `circuits/`. Compile and test the circuits with:

```shell
nargo compile --workspace
nargo test --workspace
```

`nargo compile` writes each circuit's artifact to `circuits/target/<circuit>.json`. Each circuit's `Prover.toml` holds a valid spend of the first note of a tree, so `nargo execute --workspace` solves all three circuits and writes their witnesses next to the artifacts. `yarn generate-prover-toml` regenerates these files from the TypeScript helpers.

Compiling `sha256_tree` prints a `bug: Brillig function call isn't properly covered by a manual constraint` warning from inside noir-lang/sha256 ([noir-lang/sha256#61](https://github.com/noir-lang/sha256/issues/61)). It is a false positive for these circuits. Their preimages have a fixed length, and for every message block, `build_msg_block` asserts each of the block's 16 words against the four message bytes it packs, so the unconstrained helper that builds the block cannot return anything else.

### Proving with `bb`

```shell
nargo execute --package poseidon2_tree
bb prove -b target/poseidon2_tree.json -w target/poseidon2_tree.gz -o target/proof --write_vk
bb verify -k target/proof/vk -p target/proof/proof -i target/proof/public_inputs
```

### Proving in TypeScript

The tests in `test/` build the merkle tree, notes and nullifiers in TypeScript (`utils/`), generate the witness with [noir_js](https://www.npmjs.com/package/@noir-lang/noir_js) and prove with bb.js's UltraHonk backend:

```ts
const api = await Barretenberg.new();
const backend = new UltraHonkBackend(circuit.bytecode, api);

const { witness } = await new Noir(circuit).execute(inputs);
const proof = await backend.generateProof(witness);
const verified = await backend.verifyProof(proof);
```

The inputs look like this, with field values given as hex strings:

```ts
const inputs = {
  recipient,
  priv_key,
  note_root: tree.root(),
  index: 0,
  note_hash_path: tree.proof(0).pathElements,
  secret,
  nullifierHash,
};
```

`proof.publicInputs` lists the circuit's public inputs in the order it declares them (`recipient`, `note_root`, `nullifierHash`), followed by the returned recipient. The tests check that a proof stops verifying once any of them is changed.

The tests run the same spends, tampered proofs and failing inputs against every circuit. They compute Poseidon2 with bb.js, but sha256 with `node:crypto` and keccak256 with [@noble/hashes](https://www.npmjs.com/package/@noble/hashes), so the sha256 and keccak256 tests check the Noir code against independent implementations.

Run all the TypeScript tests from the repository root with:

```shell
yarn test
```

### Solidity verifier

To verify proofs on-chain, prove with the `evm` verifier target and generate a verifier contract from the verification key:

```shell
bb prove -b target/poseidon2_tree.json -w target/poseidon2_tree.gz -o target/evm --write_vk -t evm
bb write_solidity_verifier -k target/evm/vk -o target/evm/Verifier.sol -t evm
```

With bb.js, pass `{ verifierTarget: 'evm' }` to `generateProof`, `getVerificationKey` and `getSolidityVerifier`. The verifier is tied to the circuit: whenever the circuit changes, generate a new one.
