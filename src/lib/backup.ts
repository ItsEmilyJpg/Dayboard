// Backups to the owner's own backup-vault (a small versioned store on her server): the board as its export file, put whenever it changes, every change kept there as a version.
// The board in chrome.storage.sync belongs to the extension's id, and an unpacked build's id comes from its folder, so moving the folder once left a new, empty board; the vault keeps the board outside the browser.
// The vault's address and token live in chrome.storage.local, on this device only: a token in the synced board would travel to every browser signed in to it.

export interface BackupConfig {
  url: string
  token: string
}

export interface BackupStatus {
  /** When the last attempt finished. */
  at: number
  version?: string
  error?: string
}

export interface BackupVersion {
  id: string
  at: number
  size: number
}

export const BACKUP_CONFIG_KEY = "dayboard-backup"
export const BACKUP_STATUS_KEY = "dayboard-backup-status"
const BOARD_PATH = "/v1/dayboard/board.json"
const VERSION_ID = /^\d{13}-[0-9a-f]{12}$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// "https://vault.example.com/" and "https://vault.example.com" are the same vault; a path is kept for a vault behind a prefix.
// Only https: the token goes along with every request, and the extension may only ask for https hosts.
export const normalizeVaultUrl = (value: string): string => {
  try {
    const url = new URL(value.trim())

    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      return ""
    }

    return url.origin + url.pathname.replace(/\/+$/, "")
  } catch {
    return ""
  }
}

/** The host permission the vault needs, asked for from a click as the GitLab card asks for its host. */
export const vaultOrigins = (config: BackupConfig): string[] => [
  `https://${new URL(config.url).hostname}/*`
]

const isConfig = (value: unknown): value is BackupConfig =>
  isRecord(value) &&
  typeof value["url"] === "string" &&
  normalizeVaultUrl(value["url"]) !== "" &&
  typeof value["token"] === "string" &&
  value["token"] !== ""

const isStatus = (value: unknown): value is BackupStatus =>
  isRecord(value) && typeof value["at"] === "number"

const hasLocalStorage = (): boolean =>
  typeof chrome !== "undefined" && chrome.storage?.local !== undefined

export const readBackupConfig = async (): Promise<BackupConfig | null> => {
  if (!hasLocalStorage()) {
    return null
  }

  const value = (await chrome.storage.local.get(BACKUP_CONFIG_KEY))[BACKUP_CONFIG_KEY]
  return isConfig(value) ? { url: normalizeVaultUrl(value.url), token: value.token } : null
}

export const writeBackupConfig = async (config: BackupConfig | null): Promise<void> => {
  if (!hasLocalStorage()) {
    return
  }

  if (config) {
    await chrome.storage.local.set({ [BACKUP_CONFIG_KEY]: config })
  } else {
    await chrome.storage.local.remove([BACKUP_CONFIG_KEY, BACKUP_STATUS_KEY])
  }
}

export const readBackupStatus = async (): Promise<BackupStatus | null> => {
  if (!hasLocalStorage()) {
    return null
  }

  const value = (await chrome.storage.local.get(BACKUP_STATUS_KEY))[BACKUP_STATUS_KEY]
  return isStatus(value) ? value : null
}

export const writeBackupStatus = async (status: BackupStatus): Promise<void> => {
  if (hasLocalStorage()) {
    await chrome.storage.local.set({ [BACKUP_STATUS_KEY]: status })
  }
}

const vaultFetch = async (
  config: BackupConfig,
  path: string,
  init: RequestInit = {}
): Promise<Response> => {
  let response: Response

  try {
    response = await fetch(config.url + path, {
      ...init,
      cache: "no-store",
      credentials: "omit",
      headers: {
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${config.token}`
      }
    })
  } catch {
    throw new Error("Couldn’t reach the backup vault.")
  }

  if (response.status === 401) {
    throw new Error("The backup vault didn’t accept the token.")
  }

  if (!response.ok) {
    throw new Error(`The backup vault answered ${response.status}.`)
  }

  return response
}

/** Puts the board and resolves to the version the vault keeps it as; the same board twice is one version. */
export const pushBackup = async (config: BackupConfig, board: string): Promise<string> => {
  const response = await vaultFetch(config, BOARD_PATH, {
    body: board,
    headers: { "Content-Type": "application/json" },
    method: "PUT"
  })
  const answer: unknown = await response.json()

  return isRecord(answer) && typeof answer["version"] === "string" ? answer["version"] : ""
}

/** Newest first. A vault that has nothing yet answers 404, which is an empty list here. */
export const listBackups = async (config: BackupConfig): Promise<BackupVersion[]> => {
  let response: Response

  try {
    response = await vaultFetch(config, `${BOARD_PATH}/versions`)
  } catch (cause) {
    if (cause instanceof Error && cause.message.endsWith("404.")) {
      return []
    }
    throw cause
  }

  const answer: unknown = await response.json()
  const versions = isRecord(answer) && Array.isArray(answer["versions"]) ? answer["versions"] : []

  return versions.filter(
    (version): version is BackupVersion =>
      isRecord(version) &&
      typeof version["id"] === "string" &&
      VERSION_ID.test(version["id"]) &&
      typeof version["at"] === "number" &&
      typeof version["size"] === "number"
  )
}

export const fetchBackup = async (config: BackupConfig, id: string): Promise<string> => {
  if (!VERSION_ID.test(id)) {
    throw new Error("That backup can’t be found.")
  }

  return (await vaultFetch(config, `${BOARD_PATH}/versions/${id}`)).text()
}
