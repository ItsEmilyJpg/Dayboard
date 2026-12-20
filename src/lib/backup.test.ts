import { afterEach, describe, expect, it, vi } from "vitest"

import {
  fetchBackup,
  listBackups,
  normalizeVaultUrl,
  pushBackup,
  vaultOrigins,
  type BackupConfig
} from "./backup"

const config: BackupConfig = { url: "https://vault.example.com", token: "secret-token" }

const answer = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("normalizeVaultUrl", () => {
  it("keeps an https origin and path, without a trailing slash", () => {
    expect(normalizeVaultUrl(" https://Vault.example.com/ ")).toBe("https://vault.example.com")
    expect(normalizeVaultUrl("https://example.com/vault/")).toBe("https://example.com/vault")
  })

  it("refuses anything the token should not be sent to", () => {
    expect(normalizeVaultUrl("http://vault.example.com")).toBe("")
    expect(normalizeVaultUrl("https://user:pass@vault.example.com")).toBe("")
    expect(normalizeVaultUrl("https://vault.example.com/?x=1")).toBe("")
    expect(normalizeVaultUrl("vault.example.com")).toBe("")
  })
})

describe("vaultOrigins", () => {
  it("asks for the vault's host only", () => {
    expect(vaultOrigins({ ...config, url: "https://vault.example.com:8443/v" })).toEqual([
      "https://vault.example.com/*"
    ])
  })
})

describe("talking to the vault", () => {
  it("puts the board with the token and reads back the version", async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer(201, { version: "v1" }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(pushBackup(config, '{"widgets":[]}')).resolves.toBe("v1")
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("https://vault.example.com/v1/dayboard/board.json")
    expect(init.method).toBe("PUT")
    expect(init.body).toBe('{"widgets":[]}')
    expect(init.credentials).toBe("omit")
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer secret-token")
  })

  it("says why a backup failed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer(401, {})))
    await expect(pushBackup(config, "{}")).rejects.toThrow("didn’t accept the token")

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
    await expect(pushBackup(config, "{}")).rejects.toThrow("Couldn’t reach")
  })

  it("lists only well-formed versions, and none before the first backup", async () => {
    const good = { id: "1766000000000-0123456789ab", at: 1766000000000, size: 10 }
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(answer(200, { versions: [good, { id: "../x", at: 1, size: 1 }] }))
    )
    await expect(listBackups(config)).resolves.toEqual([good])

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer(404, {})))
    await expect(listBackups(config)).resolves.toEqual([])
  })

  it("fetches a version only by a version id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer(200, '{"widgets":[]}'))
    vi.stubGlobal("fetch", fetchMock)

    await expect(fetchBackup(config, "1766000000000-0123456789ab")).resolves.toBe('{"widgets":[]}')
    await expect(fetchBackup(config, "../../etc")).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
