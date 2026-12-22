// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import type { Backup } from "~/hooks/useBackup"

import { BackupSection } from "./BackupSection"

const backupOf = (overrides: Partial<Backup> = {}): Backup => ({
  config: null,
  status: null,
  connect: vi.fn().mockResolvedValue(null),
  disconnect: vi.fn().mockResolvedValue(undefined),
  backUpNow: vi.fn().mockResolvedValue(undefined),
  listVersions: vi.fn().mockResolvedValue([]),
  fetchVersion: vi.fn().mockResolvedValue("{}"),
  ...overrides
})

describe("BackupSection", () => {
  it("connects with the vault's https address and the token", async () => {
    const backup = backupOf()
    render(<BackupSection backup={backup} onRestore={vi.fn()} />)

    fireEvent.change(screen.getByLabelText("Vault address"), {
      target: { value: "https://vault.example.com/" }
    })
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: " abc " } })
    fireEvent.click(screen.getByRole("button", { name: "Connect" }))

    await waitFor(() =>
      expect(backup.connect).toHaveBeenCalledWith({
        url: "https://vault.example.com",
        token: "abc"
      })
    )
  })

  it("refuses an address that is not https without asking for it", async () => {
    const backup = backupOf()
    render(<BackupSection backup={backup} onRestore={vi.fn()} />)

    fireEvent.change(screen.getByLabelText("Vault address"), {
      target: { value: "http://vault.example.com" }
    })
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "abc" } })
    fireEvent.click(screen.getByRole("button", { name: "Connect" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("https")
    expect(backup.connect).not.toHaveBeenCalled()
  })

  it("lists the versions and restores the one picked", async () => {
    const at = Date.UTC(2026, 11, 18, 12, 0)
    const backup = backupOf({
      config: { url: "https://vault.example.com", token: "abc" },
      status: { at, version: "v" },
      listVersions: vi.fn().mockResolvedValue([{ id: "1766059200000-0123456789ab", at, size: 10 }])
    })
    const onRestore = vi.fn().mockResolvedValue(null)
    render(<BackupSection backup={backup} onRestore={onRestore} />)

    expect(screen.getByRole("status")).toHaveTextContent("Backed up")
    fireEvent.click(screen.getByRole("button", { name: "Versions" }))
    const list = await screen.findByRole("list", { name: "Backup versions" })
    fireEvent.click(list.querySelector("button")!)

    await waitFor(() => expect(onRestore).toHaveBeenCalledWith("1766059200000-0123456789ab"))
  })

  it("tells a failed backup", () => {
    render(
      <BackupSection
        backup={backupOf({
          config: { url: "https://vault.example.com", token: "abc" },
          status: { at: Date.now(), error: "Couldn’t reach the backup vault." }
        })}
        onRestore={vi.fn()}
      />
    )

    expect(screen.getByRole("status")).toHaveTextContent("Last backup failed")
  })
})
