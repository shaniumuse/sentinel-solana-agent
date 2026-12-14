// Read-only Solana RPC client (public mainnet-beta by default).
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`Solana RPC ${method}: ${j.error.message}`);
  return j.result;
}

export const solana = {
  async tokenSupply(mint) {
    const r = await rpc('getTokenSupply', [mint]);
    return { amount: r.value.uiAmount, decimals: r.value.decimals };
  },
  async accountInfo(pubkey) {
    const r = await rpc('getAccountInfo', [pubkey, { encoding: 'jsonParsed' }]);
    return r.value ? { lamports: r.value.lamports, owner: r.value.owner, executable: r.value.executable } : null;
  },
  async balanceSol(pubkey) {
    const r = await rpc('getBalance', [pubkey]);
    return r.value / 1e9;
  },
  async slot() { return rpc('getSlot', []); },
  // Enrich a candidate: mint supply + whether the mint account exists on-chain.
  async enrichMint(mint) {
    if (!mint) return null;
    try {
      const [supply, info] = await Promise.all([this.tokenSupply(mint), this.accountInfo(mint)]);
      return { mint, supply: supply.amount, decimals: supply.decimals, onChain: !!info, owner: info?.owner || null };
    } catch (e) { return { mint, error: e.message }; }
  },
};
