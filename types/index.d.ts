export type Frame = string[]

declare module 'claude-code' {
  interface PluginState {
    'ascii-spin': { frame: Frame }
  }
}

// The runtime has these (the engine's $.fs.read docs use them) but its es2023 lib does not declare them.
declare global {
  interface Uint8ArrayConstructor {
    fromBase64(base64: string): Uint8Array
  }
  interface Uint8Array {
    toBase64(): string
  }
}
