// Numbers of a collection run 1..issued and every issued NFT has a picture on
// nft.fragment.com, so the issued count is the highest number whose picture
// exists. Used by the server, the snapshot script and the static build.

/**
 * Highest existing number, given one known to exist (`lo`, 0 if none).
 * Gallops upwards, then binary searches the gap. Some numbers have no picture
 * (a gap in the middle of a collection), so with `window` > 1 a number counts
 * as present when it or one of the next `window - 1` numbers exists.
 */
export async function findIssued(lo: number, probe: (n: number) => Promise<boolean>, window = 1): Promise<number> {
  const exists = async (n: number) => {
    for (let i = 0; i < window; i++) if (await probe(n + i)) return true;
    return false;
  };
  let step = 1;
  let hi = lo + 1;
  while (await exists(hi)) {
    lo = hi;
    step *= 2;
    hi = lo + step;
  }
  // lo exists (or is 0), hi does not.
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await exists(mid)) lo = mid;
    else hi = mid;
  }
  // lo may be a gap just below the last issued number.
  for (let i = window - 1; i > 0; i--) if (await probe(lo + i)) return lo + i;
  return lo;
}
