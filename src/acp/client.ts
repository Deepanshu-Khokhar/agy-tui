// JSON-RPC 2.0 client for `agy acp` over stdio (newline-delimited JSON).
import type {
  ConfigOption,
  ContentBlock,
  InitializeResult,
  McpServer,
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
  close(): void | Promise<void>
}

/** Time a wrapped child gets to exit after its stdin closes, before its process group is TERMed. */
export const CLOSE_GRACE_MS = 5000
/** Time a TERMed process group gets before it is SIGKILLed. */
export const KILL_ESCALATION_MS = 2000
/** ACP server name for the installed codebase-memory-mcp binary. */
export const CODEBASE_MEMORY_MCP_NAME = "codebase-memory-mcp"

/**
 * Resolves the installed `codebase-memory-mcp` binary from PATH for ACP `session/new` and `session/load`.
 * Pass false to skip attaching it. A missing binary is an error, not a silent fallback.
 */
export function resolveCodebaseMemory(enabled = true): McpServer[] {
  if (!enabled) return []
  const command = Bun.which(CODEBASE_MEMORY_MCP_NAME, { PATH: process.env.PATH })
  if (!command) {
    throw new Error(
      "codebase-memory-mcp was not found on PATH. Install codebase-memory-mcp, or run without it using --no-codebase-memory.",
    )
  }
  return [{ name: CODEBASE_MEMORY_MCP_NAME, command, args: [], env: [] }]
}

/**
 * Starts `agy acp` through the installed bili launcher by default. Pass false for a direct launch.
 * Binaries come from PATH and run without a shell. A missing launcher is an error, not a silent fallback.
 */
export function spawnAgy(args: string[] = [], billionContext = true): Transport {
  if (!billionContext) return launch(["agy", "acp", ...args], false)
  const PATH = process.env.PATH
  const bili = Bun.which("bili", { PATH })
  if (!bili) {
    throw new Error(
      "bili (billion-context) was not found on PATH. Install billion-context, or run without it using --no-billion-context.",
    )
  }
  if (!Bun.which("agy", { PATH })) {
    throw new Error("agy (Antigravity CLI) was not found on PATH. bili wraps agy, so install the Antigravity CLI first.")
  }
  return launch([bili, "--no-auto-update", "antigravity", "acp", ...args], true)
}

/**
 * Runs argv with piped stdio. A wrapped run leads its own process group (`detached`) so the group can be
 * checked and, as a last resort, signalled. Close stdin first so agy can exit and bili can release its
 * proxy. A shared listener can outlive this launch: its lifecycle belongs to bili, not the TUI.
 */
function launch(argv: string[], wrapped: boolean): Transport {
  // Pass env explicitly: Bun resolves argv[0] through the PATH in this env, matching the Bun.which lookup above.
  const proc = Bun.spawn(argv, { stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: wrapped, env: process.env })
  let lineCb: (l: string) => void = () => {}
  let closeCb: (c: number | null, s: string) => void = () => {}
  let stderrTail = ""
  let closing: Promise<void> | undefined
  let retired = false

  const groupSignal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-proc.pid, sig)
    } catch {} // ESRCH: the group is already gone
  }
  const groupAlive = () => {
    if (retired) return false
    try {
      process.kill(-proc.pid, 0)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") retired = true
      return false
    }
  }
  // Resolves true once the group is empty, or false after ms.
  const groupGone = async (ms: number) => {
    for (let waited = 0; waited < ms; waited += 25) {
      if (!groupAlive()) return true
      await Bun.sleep(25)
    }
    return !groupAlive()
  }
  const shutdown = async () => {
    if (!wrapped) {
      try {
        proc.kill()
      } catch {}
      return
    }
    try {
      // end() may return a Promise when a write is pending. Don't let it block the timeout.
      void Promise.resolve(proc.stdin.end()).catch(() => {})
    } catch {}
    if (await groupGone(CLOSE_GRACE_MS)) return
    groupSignal("SIGTERM")
    if (await groupGone(KILL_ESCALATION_MS)) return
    groupSignal("SIGKILL")
  }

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
    // A last message the agent wrote without a trailing newline before exiting.
    buf += dec.decode()
    if (buf.trim()) lineCb(buf)
  })()
  ;(async () => {
    const dec = new TextDecoder()
    for await (const chunk of proc.stderr) stderrTail = (stderrTail + dec.decode(chunk, { stream: true })).slice(-2000)
  })()
  proc.exited.then(code => {
    if (wrapped) groupAlive() // Remember an empty group; never signal a recycled pid on a later quit.
    closeCb(code, stderrTail)
  })
  return {
    write: line => {
      if (closing) return // stdin is already ended; nothing can answer a request now
      proc.stdin.write(line + "\n")
      proc.stdin.flush()
    },
    onLine: cb => (lineCb = cb),
    onClose: cb => (closeCb = cb),
    close: () => (closing ??= shutdown()),
  }
}

type Pending = { resolve(v: any): void; reject(e: Error): void; timer?: ReturnType<typeof setTimeout> }

/** Startup, session listing and config requests must not hang the UI forever. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20_000

export class AcpClient {
  private nextId = 0
  private pending = new Map<number, Pending>()
  private closed = false

  constructor(
    private transport: Transport,
    private handlers: AcpHandlers,
    private options: { requestTimeoutMs?: number } = {},
  ) {
    transport.onLine(line => this.receive(line))
    transport.onClose((code, tail) => {
      this.closed = true
      for (const p of this.pending.values()) {
        if (p.timer) clearTimeout(p.timer)
        p.reject(new Error(`agy exited (${code}): ${tail}`))
      }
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
      if (p.timer) clearTimeout(p.timer)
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

  /** A timeout of 0 disables the watchdog (used for a prompt that may run for minutes). */
  request<T = unknown>(
    method: string,
    params: object,
    timeoutMs = this.options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      if (this.closed) {
        reject(new Error("agy connection is closed"))
        return
      }
      const timer = timeoutMs > 0
        ? setTimeout(() => {
          if (!this.pending.delete(id)) return
          reject(new Error(`agy did not answer ${method} within ${timeoutMs} ms`))
        }, timeoutMs)
        : undefined
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.transport.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
      } catch (error) {
        this.pending.delete(id)
        if (timer) clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  notify(method: string, params: object) {
    if (this.closed) return
    this.transport.write(JSON.stringify({ jsonrpc: "2.0", method, params }))
  }

  initialize() {
    return this.request<InitializeResult>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    })
  }

  newSession(cwd: string, mcpServers: McpServer[] = []) {
    return this.request<NewSessionResult>("session/new", { cwd, mcpServers })
  }

  /** Replays history as session/update notifications, then resolves. */
  loadSession(sessionId: string, cwd: string, mcpServers: McpServer[] = []) {
    return this.request<{ configOptions?: ConfigOption[] }>("session/load", { sessionId, cwd, mcpServers })
  }

  listSessions(cwd?: string) {
    return this.request<{ sessions: SessionSummary[] }>("session/list", cwd ? { cwd } : {})
  }

  prompt(sessionId: string, prompt: ContentBlock[]) {
    // A turn can legitimately run for a long time. The user can interrupt it;
    // startup, listing and config requests are the ones with watchdogs.
    return this.request<PromptResult>("session/prompt", { sessionId, prompt }, 0)
  }

  cancel(sessionId: string) {
    this.notify("session/cancel", { sessionId })
  }

  /** configId: "model" | "thought_level" | "mode". Returns the full updated option list. */
  setConfigOption(sessionId: string, configId: string, value: string) {
    return this.request<{ configOptions: ConfigOption[] }>("session/set_config_option", { sessionId, configId, value })
  }

  close(): void | Promise<void> {
    this.closed = true
    for (const p of this.pending.values()) {
      if (p.timer) clearTimeout(p.timer)
      p.reject(new Error("agy connection is closed"))
    }
    this.pending.clear()
    return this.transport.close()
  }
}
