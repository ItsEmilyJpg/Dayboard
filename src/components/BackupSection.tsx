import { useState, type FormEvent } from "react"

import type { Backup } from "~/hooks/useBackup"
import { normalizeVaultUrl, type BackupStatus, type BackupVersion } from "~/lib/backup"

interface BackupSectionProps {
  backup: Backup
  /** Puts that version on the board the way an import does, with its Undo. Resolves to why it failed, or null. */
  onRestore: (id: string) => Promise<string | null>
}

const VERSIONS_SHOWN = 15

const when = (at: number): string =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(at)

const statusLine = (status: BackupStatus | null): string => {
  if (!status) {
    return "Not backed up yet."
  }
  return status.error ? `Last backup failed: ${status.error}` : `Backed up ${when(status.at)}.`
}

const ConnectForm = ({ backup }: Pick<BackupSectionProps, "backup">) => {
  const [url, setUrl] = useState("")
  const [token, setToken] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const vault = normalizeVaultUrl(url)

    if (!vault) {
      setError("Enter the vault’s https address.")
      return
    }

    setBusy(true)
    setError(await backup.connect({ url: vault, token: token.trim() }))
    setBusy(false)
  }

  return (
    <form className="settings-backup-form" onSubmit={(event) => void submit(event)}>
      <label className="form-label-group">
        <span>Vault address</span>
        <input
          onChange={(event) => setUrl(event.currentTarget.value)}
          placeholder="https://vault.example.com"
          type="url"
          value={url}
        />
      </label>
      <label className="form-label-group">
        <span>Token</span>
        <input
          autoComplete="off"
          onChange={(event) => setToken(event.currentTarget.value)}
          type="password"
          value={token}
        />
      </label>
      <div className="settings-actions">
        <button className="secondary-button" disabled={busy || !url || !token} type="submit">
          Connect
        </button>
      </div>
      {error ? (
        <p className="form-note form-note--error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  )
}

export const BackupSection = ({ backup, onRestore }: BackupSectionProps) => {
  const [versions, setVersions] = useState<BackupVersion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await task()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn’t work.")
    }
    setBusy(false)
  }

  const showVersions = () =>
    run(async () => {
      setVersions(versions ? null : (await backup.listVersions()).slice(0, VERSIONS_SHOWN))
    })

  const restore = (id: string) =>
    run(async () => {
      const refused = await onRestore(id)
      if (refused) {
        setError(refused)
      }
    })

  return (
    <section className="settings-section">
      <div className="form-label-group">
        <span>Backup</span>
        {backup.config ? (
          <div className="settings-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => void run(backup.backUpNow)}
              type="button"
            >
              Back up now
            </button>
            <button
              aria-expanded={versions !== null}
              className="secondary-button"
              disabled={busy}
              onClick={() => void showVersions()}
              type="button"
            >
              Versions
            </button>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => void run(backup.disconnect)}
              type="button"
            >
              Disconnect
            </button>
          </div>
        ) : null}
      </div>

      {backup.config ? (
        <p className="form-note" role="status">
          {statusLine(backup.status)} Every change is kept as a version at{" "}
          {new URL(backup.config.url).host}.
        </p>
      ) : (
        <>
          <p className="form-note">Keep every version of your board in your own backup vault.</p>
          <ConnectForm backup={backup} />
        </>
      )}

      {versions ? (
        versions.length ? (
          <ul aria-label="Backup versions" className="settings-backup-versions">
            {versions.map((version) => (
              <li key={version.id}>
                <span>{when(version.at)}</span>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => void restore(version.id)}
                  type="button"
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="form-note">No versions yet.</p>
        )
      ) : null}

      {error ? (
        <p className="form-note form-note--error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
