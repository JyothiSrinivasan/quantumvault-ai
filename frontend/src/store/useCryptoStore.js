import { create } from 'zustand'

/**
 * Crypto store — holds results of cryptographic operations and
 * drives the NetworkVisualizer packet state.
 */
export const useCryptoStore = create((set) => ({
  // NetworkVisualizer packet state
  packetState: 'idle', // 'idle' | 'transmitting' | 'encrypted' | 'decrypted' | 'tampered'
  
  // Last AES operation results
  lastEncrypt: null,  // { ciphertext_b64, tag_b64, nonce_b64 }
  lastDecrypt: null,  // { plaintext_b64 }
  
  // Last key establishment results
  x25519Result: null,
  mlkem768Result: null,
  hybridResult: null,
  
  // Benchmark results
  benchmarkResults: [],
  
  // Actions
  setPacketState: (state) => set({ packetState: state }),
  setEncryptResult: (result) => set({ lastEncrypt: result, packetState: 'encrypted' }),
  setDecryptResult: (result) => set({ lastDecrypt: result, packetState: 'decrypted' }),
  setTamperedState: () => set({ packetState: 'tampered' }),
  setX25519Result: (result) => set({ x25519Result: result }),
  setMlkem768Result: (result) => set({ mlkem768Result: result }),
  setHybridResult: (result) => set({ hybridResult: result }),
  addBenchmarkResult: (result) => set((s) => ({ benchmarkResults: [...s.benchmarkResults, result] })),
  reset: () => set({ packetState: 'idle', lastEncrypt: null, lastDecrypt: null }),
}))
