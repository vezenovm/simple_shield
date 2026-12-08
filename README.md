# simple_shield
Basic Noir private proof of membership

## Requirements

- [Noir](https://noir-lang.org/docs/getting_started/quick_start) `nargo` 1.0.0, installed with `noirup -v 1.0.0`.
- [Node.js](https://nodejs.org) 22.12 or later and [yarn](https://classic.yarnpkg.com/lang/en/docs/install/) 1.x for the TypeScript tests.
- Optional: Barretenberg's `bb` 6.x CLI (`bbup -v 6.1.0`) to prove and verify from the command line. The TypeScript tests use [bb.js](https://www.npmjs.com/package/@aztec-foundation/bb.js), which ships its own Barretenberg.

## Circuits

The Noir workspace in `circuits/` holds two circuits. Each proves that the prover knows the private key and secret of a note whose commitment is a leaf of a depth-3 merkle tree with a public root, and that the public nullifier was derived from that note. The recipient is a public input, so a proof cannot be reused to pay someone else.

- `poseidon2_tree` hashes everything with Poseidon2: the note commitment, the nullifier and the merkle tree. The tree hashes its nodes the way Aztec's append-only trees do (`merkle_hash` and `root_from_sibling_path` in the `types` crate of [Aztec's protocol circuits](https://github.com/AztecProtocol/aztec-packages/tree/v6.1.0/noir-projects/fnd/noir-protocol-circuits)), and each hash takes its own domain separator. Its tests check the tree against reference roots from Aztec's own tests.
- `mimc_tree` uses Pedersen for the note commitment and nullifier and MiMC for the merkle tree. MiMC is cheap to compute in Solidity, so the tree can be kept on-chain. `npx tsx scripts/compileHasher.ts` writes circomlib's MiMC7 contract to `build/Hasher.json`. The contract exposes the permutation `MiMCpe7(x, k)`, not the node hash itself: an on-chain tree computes the hash of `(left, right)` as `r = 0`, then `r = r + x + MiMCpe7(x, r)` for `x = left`, then `x = right` (mod the BN254 scalar field), which is circomlibjs's `multiHash`.

Poseidon2 is a native gate in UltraHonk, while Pedersen needs large lookup tables, so the all-Poseidon2 circuit is much smaller:

| Circuit | ACIR opcodes | UltraHonk gates |
| --- | --- | --- |
| `poseidon2_tree` | 43 | 3,922 |
| `mimc_tree` | 2,256 | 28,680 |

Run `bb gates -b circuits/target/<circuit>.json` to see these numbers.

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

`nargo compile` writes each circuit's artifact to `circuits/target/<circuit>.json`. Each circuit's `Prover.toml` holds a valid spend of the first note of a tree, so `nargo execute --workspace` solves both circuits and writes their witnesses next to the artifacts. `yarn generate-prover-toml` regenerates these files from the TypeScript helpers.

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
