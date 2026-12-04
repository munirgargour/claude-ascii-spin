export type Frame = string[]

declare module 'claude-code' {
  interface PluginState {
    'ascii-spin': { frame: Frame; playing: boolean }
  }
}
