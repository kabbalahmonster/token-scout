import type { Candidate } from './types.js';

export function candidateMarketCap(candidate: Candidate): { value: string; estimated: boolean } | null {
  const reported = Number(candidate.latestSnapshot?.marketCapUsd);
  if (Number.isFinite(reported) && reported > 0) return { value: String(reported), estimated: false };
  const price = Number(candidate.latestSnapshot?.priceUsd);
  const supply = Number(candidate.totalSupply);
  const decimals = candidate.decimals;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(supply) || supply <= 0 || decimals === null || decimals < 0 || decimals > 255) return null;
  const estimate = price * supply / 10 ** decimals;
  return Number.isFinite(estimate) && estimate > 0 ? { value: String(estimate), estimated: true } : null;
}
