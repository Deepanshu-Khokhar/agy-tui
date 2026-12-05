import { expect, test } from "bun:test"
import { AcpClient, type AcpHandlers, type Transport } from "../src/acp/client"

function fakeTransport() {
  let line = (_line: string) => {}
  let close = (_code: number | null, _tail: string) => {}
  const writes: any[] = []
  const transport: Transport = {
    write(value) {
      writes.push(JSON.parse(value))
    },
    onLine(cb) {
      line = cb
    },
    onClose(cb) {
      close = cb
    },
    close() {},
  }
  return {
    transport,
    writes,
    emit(message: object) {
      line(JSON.stringify(message))
    },
    exit(code: number, tail: string) {
      close(code, tail)
    },
  }
}

const handlers: AcpHandlers = {
  onUpdate() {},
  onPermission: async () => ({ outcome: "cancelled" }),
}

test("a request that is never answered times out", async () => {
  const fake = fakeTransport()
  const client = new AcpClient(fake.transport, handlers, { requestTimeoutMs: 25 })
  await expect(client.initialize()).rejects.toThrow("agy did not answer initialize within 25 ms")
})

test("requests after close reject immediately", async () => {
  const fake = fakeTransport()
  const client = new AcpClient(fake.transport, handlers, { requestTimeoutMs: 0 })
  await client.close()
  await expect(client.initialize()).rejects.toThrow("agy connection is closed")
})

test("a prompt has no watchdog and still resolves", async () => {
  const fake = fakeTransport()
  const client = new AcpClient(fake.transport, handlers, { requestTimeoutMs: 10 })
  const pending = client.prompt("session", [{ type: "text", text: "hello" }])
  let settled = false
  void pending.then(() => (settled = true), () => (settled = true))
  await Bun.sleep(40)
  expect(settled).toBe(false)
  fake.emit({ jsonrpc: "2.0", id: fake.writes[0].id, result: { stopReason: "end_turn" } })
  await expect(pending).resolves.toEqual({ stopReason: "end_turn" })
})
