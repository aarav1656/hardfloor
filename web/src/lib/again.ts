/** Asks the RPC again after a fault of its own (it throws a plain object, or the fetch fails). For calls that move nothing. */
export async function again<T>(ask: () => Promise<T>, waitMs = 1500): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch (err) {
      const fault = !(err instanceof Error) || err instanceof TypeError;
      if (!fault || tries === 4) throw err;
      await new Promise((r) => setTimeout(r, waitMs * tries));
    }
  }
}
