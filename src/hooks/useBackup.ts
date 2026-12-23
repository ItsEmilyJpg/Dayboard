import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  BACKUP_CONFIG_KEY,
  BACKUP_STATUS_KEY,
  fetchBackup,
  listBackups,
  pushBackup,
  readBackupConfig,
  readBackupStatus,
  vaultOrigins,
  writeBackupConfig,
  writeBackupStatus,
  type BackupConfig,
  type BackupStatus,
  type BackupVersion
} from "~/lib/backup"
import { serializeDayboardState } from "~/lib/storage"
import type { DayboardState } from "~/lib/types"

// A change is backed up once the board has been still this long, so a burst of edits is one version rather than one per keystroke.
export const BACKUP_DELAY_MS = 30_000

export interface Backup {
  config: BackupConfig | null
  status: BackupStatus | null
  /** Must run inside a click: it asks for the vault's host. Resolves to why it failed, or null. */
  connect: (config: BackupConfig) => Promise<string | null>
  disconnect: () => Promise<void>
  backUpNow: () => Promise<void>
  listVersions: () => Promise<BackupVersion[]>
  fetchVersion: (id: string) => Promise<string>
}

const message = (cause: unknown): string =>
  cause instanceof Error ? cause.message : "The backup didn’t go through."

// Every open board tab backs up what it shows; the vault keeps one version of the same board, so a second tab sending it again writes nothing.
// A board that has not loaded yet (null) is never sent, so a vault is not handed an empty board in its place.
export const useBackup = (state: DayboardState | null, isLoading: boolean): Backup => {
  const [config, setConfig] = useState<BackupConfig | null>(null)
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const lastSent = useRef<string | null>(null)
  const board = useMemo(() => (state ? serializeDayboardState(state) : null), [state])

  useEffect(() => {
    void readBackupConfig().then(setConfig)
    void readBackupStatus().then(setStatus)

    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
      return
    }

    // Another tab connecting, disconnecting, or backing up is told here too.
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") {
        return
      }
      if (BACKUP_CONFIG_KEY in changes) {
        void readBackupConfig().then(setConfig)
      }
      if (BACKUP_STATUS_KEY in changes) {
        void readBackupStatus().then(setStatus)
      }
    }

    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  const send = useCallback(async (target: BackupConfig, body: string) => {
    let next: BackupStatus

    try {
      next = { at: Date.now(), version: await pushBackup(target, body) }
      lastSent.current = body
    } catch (cause) {
      next = { at: Date.now(), error: message(cause) }
    }

    setStatus(next)
    await writeBackupStatus(next)
  }, [])

  useEffect(() => {
    if (isLoading || !config || board === null || board === lastSent.current) {
      return
    }

    const timeout = window.setTimeout(() => void send(config, board), BACKUP_DELAY_MS)
    return () => window.clearTimeout(timeout)
  }, [board, config, isLoading, send])

  const connect = useCallback(
    async (next: BackupConfig) => {
      try {
        if (!(await chrome.permissions.request({ origins: vaultOrigins(next) }))) {
          return "Dayboard needs access to the vault’s address to back up there."
        }
        await listBackups(next)
      } catch (cause) {
        return message(cause)
      }

      await writeBackupConfig(next)
      setConfig(next)
      if (board !== null) {
        await send(next, board)
      }
      return null
    },
    [board, send]
  )

  const disconnect = useCallback(async () => {
    await writeBackupConfig(null)
    lastSent.current = null
    setConfig(null)
    setStatus(null)
  }, [])

  const backUpNow = useCallback(async () => {
    if (config && board !== null) {
      await send(config, board)
    }
  }, [board, config, send])

  const listVersions = useCallback(async () => (config ? listBackups(config) : []), [config])

  const fetchVersion = useCallback(
    async (id: string) => {
      if (!config) {
        throw new Error("No backup vault is connected.")
      }
      return fetchBackup(config, id)
    },
    [config]
  )

  return { config, status, connect, disconnect, backUpNow, listVersions, fetchVersion }
}
