# simple_shield
Basic Noir private proof of membership

## Requirements

- [Noir](https://noir-lang.org/docs/getting_started/quick_start) `nargo` 1.0.0, installed with `noirup -v 1.0.0`.
- [Node.js](https://nodejs.org) 22.12 or later and [yarn](https://classic.yarnpkg.com/lang/en/docs/install/) 1.x for the TypeScript tests.
- Optional: Barretenberg's `bb` 6.x CLI (`bbup -v 6.1.0`) to prove and verify from the command line, and to run `yarn bench`. The TypeScript tests use [bb.js](https://www.npmjs.com/package/@aztec-foundation/bb.js), which ships its own Barretenberg.

## Circuits

The Noir workspace in `circuits/` holds three circuits. Each proves that the prover knows the private key and secret of a note whose commitment is a leaf of a depth-3 merkle tree with a public root, and that the public nullifier was derived from that note. The recipient is a public input, so a proof cannot be reused to pay someone else.

The circuits have the same inputs and outputs, and compute a note's owner, commitment and nullifier as:

```
owner      = H(DOM_SEP__NOTE_OWNER, priv_key)
commitment = H(DOM_SEP__NOTE_HASH, owner, secret)
nullifier  = H(DOM_SEP__NOTE_NULLIFIER, commitment, index, priv_key)
```

The owner is a hash of the private key rather than an elliptic-curve public key, so the circuits use no curve operations and rely only on their hash function `H`, which each circuit also uses for its merkle tree:

- `poseidon2_tree` uses Poseidon2 and hashes the way [Aztec's protocol circuits](https://github.com/AztecProtocol/aztec-packages/tree/v6.1.0/noir-projects/fnd/noir-protocol-circuits) do.
- `sha256_tree` uses sha256, following Aztec's sha256 helpers.
- `keccak256_tree` uses Ethereum's keccak256 in the same way.

Poseidon2 is much cheaper to prove, but it is a young design. sha256 and keccak256 have a longer record of cryptanalysis and are cheap on the EVM, so a contract can keep the note tree of `sha256_tree` or `keccak256_tree` itself. All three use the same proof system, UltraHonk with KZG commitments on BN254, which is not post-quantum whatever the hash.

### Keeping the tree on-chain

A contract computes a tree node of `sha256_tree` or `keccak256_tree` from its children `left` and `right` (each a `uint256` or `bytes32`) as:

```solidity
uint256(sha256(abi.encodePacked(left, right))) >> 8    // sha256_tree
uint256(keccak256(abi.encodePacked(left, right))) >> 8 // keccak256_tree
```

The shift makes the hash fit in a field element. The TypeScript tree (`utils/MerkleTree.ts`) fills empty leaves with `sha256("simple_shield")`, so a contract must use the same value to reproduce its roots.

### Implementation

The spend logic is in the `shield` library crate (`circuits/shield`). `shield::spend` takes the hash functions as arguments, and `shield::hashers` holds the three hash families. Each circuit is a `main` that calls `shield::spend` with one family.

## Benchmarks

`yarn bench` prints two tables: one for the depth-3 spend circuits, and one for circuits that only check a depth-32 merkle path with each node hash. For each circuit it reports the ACIR opcodes, the UltraHonk gates (from `bb gates`), the proof size and the median time to prove, both natively with `bb prove` and with bb.js on its WASM backend, which is what a browser runs. Both provers are given a verification key computed beforehand. The proofs are for the `evm` verifier target, the one a [Solidity verifier](#solidity-verifier) checks.

It needs `nargo` and `bb` on `PATH`; set `BB` to pick another `bb` binary and `BENCH_RUNS` for the number of timed runs (5 by default). CI does not run it.

Results:

- Machine: Apple M4 Pro, 14 cores, 48 GiB, Darwin 24.6.0 (arm64)
- nargo 1.0.0, native bb 6.1.0, bb.js 6.1.0 (WASM, 14 threads), Node v24.22.3
- Median of 5 runs after a warm-up run; verifier target `evm`

### Spend circuits (depth 3)

| Circuit | ACIR opcodes | UltraHonk gates | Proof size | Native prove (`bb prove -k`) | bb.js prove (WASM) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poseidon2_tree` | 36 | 560 | 6,464 B | 33 ms | 31 ms |
| `sha256_tree` | 5,582 | 51,708 | 8,768 B | 208 ms | 282 ms |
| `keccak256_tree` | 5,339 | 111,424 | 9,152 B | 521 ms | 939 ms |

### Tree only (depth 32)

| Node hash | ACIR opcodes | UltraHonk gates | Proof size | Native prove (`bb prove -k`) | bb.js prove (WASM) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poseidon2` | 197 | 2,528 | 7,232 B | 50 ms | 51 ms |
| `sha256` | 32,132 | 287,207 | 9,920 B | 849 ms | 1.28 s |
| `keccak256` | 30,851 | 584,693 | 10,304 B | 2.28 s | 4.63 s |

Repeated runs on this machine agree within 8%.

sha256 and keccak256 cost far more than Poseidon2 to prove: about 9,000 gates per sha256 node hash and 18,000 per keccak256 node hash, against under 80 for Poseidon2. Proving a depth-32 sha256 path still takes just under a second natively. On the EVM the order flips: Poseidon2 has no precompile, while keccak256 is an opcode and sha256 a precompile. Proofs take 6 to 10 KB of calldata, growing with the circuit.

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

Compiling `sha256_tree` prints a `bug: Brillig function call isn't properly covered by a manual constraint` warning from inside noir-lang/sha256 ([noir-lang/sha256#61](https://github.com/noir-lang/sha256/issues/61)). It is a false positive for these circuits.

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

The tests run the same cases against all three circuits.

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

With bb.js, pass `{ verifierTarget: 'evm' }` to `generateProof`, `getVerificationKey` and `getSolidityVerifier`. The verifier is tied to the circuit: whenever the circuit changes, generate a new one. Notes committed for an earlier version of a circuit, such as one that used a Grumpkin public key as the owner, can only be spent with that version's verifier.
