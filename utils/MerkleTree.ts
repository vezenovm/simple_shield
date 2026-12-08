import type { Field } from "./fields.js";
import type { MerkleHasher } from "./hashers.js";

// sha256("simple_shield")
export const DEFAULT_ZERO_VALUE: Field =
	"0x18d85f3de6dcd78b6ffbf5d8374433a5528d8e3bf2100df0b7bb43a4c59ebd63";

export interface MerkleProof {
	root: Field;
	pathElements: Field[];
	pathIndices: number[];
	leaf: Field;
}

/** An append-only merkle tree of fixed depth, generic over its node hash. */
export class MerkleTree {
	readonly levels: number;
	readonly hashLeftRight: MerkleHasher;
	readonly zeros: Field[];
	private storage = new Map<string, Field>();
	totalLeaves = 0;

	constructor(
		levels: number,
		hashLeftRight: MerkleHasher,
		zeroValue: Field = DEFAULT_ZERO_VALUE
	) {
		this.levels = levels;
		this.hashLeftRight = hashLeftRight;

		// zeros[i] is the root of an empty subtree of height i
		this.zeros = [zeroValue];
		for (let i = 0; i < levels; i++) {
			this.zeros.push(hashLeftRight(this.zeros[i], this.zeros[i]));
		}
	}

	static indexToKey(level: number, index: number): string {
		return `${level}-${index}`;
	}

	root(): Field {
		return (
			this.storage.get(MerkleTree.indexToKey(this.levels, 0)) ??
			this.zeros[this.levels]
		);
	}

	proof(indexOfLeaf: number): MerkleProof {
		const leaf = this.storage.get(MerkleTree.indexToKey(0, indexOfLeaf));
		if (leaf === undefined) throw new Error("leaf not found");

		const pathElements: Field[] = [];
		const pathIndices: number[] = [];
		this.traverse(indexOfLeaf, (level, currentIndex, siblingIndex) => {
			pathElements.push(this.nodeOrZero(level, siblingIndex));
			pathIndices.push(currentIndex % 2);
		});

		return { root: this.root(), pathElements, pathIndices, leaf };
	}

	insert(leaf: Field) {
		this.update(this.totalLeaves, leaf, true);
		this.totalLeaves++;
	}

	update(index: number, newLeaf: Field, isInsert: boolean = false) {
		if (!Number.isInteger(index) || index < 0 || index >= 2 ** this.levels) {
			throw new Error(`index ${index} is outside a tree of depth ${this.levels}`);
		} else if (!isInsert && index >= this.totalLeaves) {
			throw Error("Use insert method for new elements.");
		} else if (isInsert && index < this.totalLeaves) {
			throw Error("Use update method for existing elements.");
		}

		const updates: [string, Field][] = [];
		let current = newLeaf;
		this.traverse(index, (level, currentIndex, siblingIndex) => {
			updates.push([MerkleTree.indexToKey(level, currentIndex), current]);
			const sibling = this.nodeOrZero(level, siblingIndex);
			current =
				currentIndex % 2 === 0
					? this.hashLeftRight(current, sibling)
					: this.hashLeftRight(sibling, current);
		});
		updates.push([MerkleTree.indexToKey(this.levels, 0), current]);

		for (const [key, value] of updates) this.storage.set(key, value);
	}

	private nodeOrZero(level: number, index: number): Field {
		return this.storage.get(MerkleTree.indexToKey(level, index)) ?? this.zeros[level];
	}

	// traverse from leaf to root with handler for target node and sibling node
	private traverse(
		indexOfLeaf: number,
		handler: (level: number, currentIndex: number, siblingIndex: number) => void
	) {
		let currentIndex = indexOfLeaf;
		for (let level = 0; level < this.levels; level++) {
			const siblingIndex = currentIndex % 2 === 0 ? currentIndex + 1 : currentIndex - 1;
			handler(level, currentIndex, siblingIndex);
			currentIndex = Math.floor(currentIndex / 2);
		}
	}
}
