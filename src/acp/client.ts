// JSON-RPC 2.0 client for `agy acp` over stdio (newline-delimited JSON).
import type {
  ConfigOption,
  ContentBlock,
  NewSessionResult,
  PermissionOutcome,
  PermissionRequest,
  PromptResult,
  SessionSummary,
  SessionUpdate,
} from "./types"

export interface AcpHandlers {
  onUpdate(sessionId: string, update: SessionUpdate): void
  onPermission(req: PermissionRequest): Promise<PermissionOutcome>
  onExit?(code: number | null, stderrTail: string): void
}

/** Anything that carries newline-delimited JSON both ways. Lets tests swap in a fake agent. */
export interface Transport {
  write(line: string): void
  onLine(cb: (line: string) => void): void
  onClose(cb: (code: number | null, stderrTail: string) => void): void
  close(): void
}

export function spawnAgy(args: string[] = []): Transport {
  const proc = Bun.spawn(["agy", "acp", ...args], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  let lineCb: (l: string) => void = () => {}
  let closeCb: (c: number | null, s: string) => void = () => {}
  let stderrTail = ""
  ;(async () => {
    const dec = new TextDecoder()
    let buf = ""
    for await (const chunk of proc.stdout) {
      buf += dec.decode(chunk, { stream: true })
      let i: number
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        if (line.trim()) lineCb(line)
      }
    }
  })()
  ;(async () => {
    const dec = new TextDecoder()
    for await (const chunk of proc.stderr) stderrTail = (stderrTail + dec.decode(chunk)).slice(-2000)
  })()
  proc.exited.then(code => closeCb(code, stderrTail))
  return {
    write: line => {
      proc.stdin.write(line + "\n")
      proc.stdin.flush()
    },
    onLine: cb => (lineCb = cb),
    onClose: cb => (closeCb = cb),
    close: () => proc.kill(),
  }
}

type Pending = { resolve(v: any): void; reject(e: Error): void }

export class AcpClient {
  private nextId = 0
  private pending = new Map<number, Pending>()

  constructor(
    private transport: Transport,
    private handlers: AcpHandlers,
  ) {
    transport.onLine(line => this.receive(line))
    transport.onClose((code, tail) => {
      for (const p of this.pending.values()) p.reject(new Error(`agy exited (${code}): ${tail}`))
      this.pending.clear()
      handlers.onExit?.(code, tail)
    })
  }

  private receive(line: string) {
    let msg: any
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    if (msg.method && msg.id != null) return void this.answer(msg)
    if (msg.method === "session/update") return this.handlers.onUpdate(msg.params.sessionId, msg.params.update)
    if (msg.id != null) {
      const p = this.pending.get(msg.id)
      if (!p) return
      this.pending.delete(msg.id)
      if (msg.error) p.reject(new Error(msg.error.message ?? "ACP error"))
      else p.resolve(msg.result)
    }
  }

  // Requests from agy to us. We advertise no fs/terminal capability, so only permission is expected.
  private async answer(msg: any) {
    const reply = (body: object) => this.transport.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...body }))
    if (msg.method === "session/request_permission") {
      const outcome = await this.handlers.onPermission(msg.params).catch(() => ({ outcome: "cancelled" }) as const)
      return reply({ result: { outcome } })
    }
    reply({ error: { code: -32601, message: `Method not supported: ${msg.method}` } })
  }

  request<T = unknown>(method: string, params: object): Promise<T> {
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.transport.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
    })
  }

  notify(method: string, params: object) {
    this.transport.write(JSON.stringify({ jsonrpc: "2.0", method, params }))
  }

  initialize() {
    return this.request<{ agentInfo?: { name: string; version: string } }>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    })
  }

  newSession(cwd: string) {
    return this.request<NewSessionResult>("session/new", { cwd, mcpServers: [] })
  }

  /** Replays history as session/update notifications, then resolves. */
  loadSession(sessionId: string, cwd: string) {
    return this.request<{ configOptions?: ConfigOption[] }>("session/load", { sessionId, cwd, mcpServers: [] })
  }

  listSessions(cwd?: string) {
    return this.request<{ sessions: SessionSummary[] }>("session/list", cwd ? { cwd } : {})
  }

  prompt(sessionId: string, prompt: ContentBlock[]) {
    return this.request<PromptResult>("session/prompt", { sessionId, prompt })
  }

  cancel(sessionId: string) {
    this.notify("session/cancel", { sessionId })
  }

  /** configId: "model" | "thought_level" | "mode". Returns the full updated option list. */
  setConfigOption(sessionId: string, configId: string, value: string) {
    return this.request<{ configOptions: ConfigOption[] }>("session/set_config_option", { sessionId, configId, value })
  }

  close() {
    this.transport.close()
  }
}
