// circomlibjs ships without type declarations; this covers the parts used here.
declare module "circomlibjs" {
	export interface Mimc7 {
		F: { toString(element: unknown, radix?: number): string };
		multiHash(inputs: (bigint | string)[], key?: bigint | string): unknown;
	}
	export function buildMimc7(): Promise<Mimc7>;
	export const mimc7Contract: {
		abi: unknown[];
		createCode(seed: string, nRounds: number): string;
	};
}
