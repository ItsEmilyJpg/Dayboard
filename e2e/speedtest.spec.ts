import type { BrowserContext, Request } from "@playwright/test"

import { expect, test } from "./fixtures"
import { addWidget, cardByTitle, openNewTab } from "./helpers"

const SERVER = "https://speedtest.cesnet.cz"

// The server is answered from here, so the spec never reaches the network.
// Pings come back at once and a download never does, which holds a run in its download for as long as the test wants to look at it.
const answerPings = (context: BrowserContext) =>
  context.route(`${SERVER}/**`, async (route) => {
    if (new URL(route.request().url()).pathname === "/backend/empty.php") {
      await route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: "" })
    }
  })

test("a speed test runs only when it is asked to, against its own server alone", async ({
  context,
  page,
  extensionId
}) => {
  await answerPings(context)
  const asked: URL[] = []
  const collect = (request: Request) => {
    if (request.url().startsWith("http")) {
      asked.push(new URL(request.url()))
    }
  }
  context.on("request", collect)

  try {
    await openNewTab(page, extensionId)
    await addWidget(page, "speedtest", "Home line")

    const card = cardByTitle(page, "Home line")
    await expect(card).toContainText("speedtest.cesnet.cz")
    expect(asked).toEqual([])

    await card.getByRole("button", { name: "Start" }).click()
    await expect(card).toContainText("speedtest.cesnet.cz · measuring download")
    await expect(card).toContainText(/Ping \d/)
    await expect.poll(() => asked.some((url) => url.pathname === "/backend/garbage.php")).toBe(true)

    // LibreSpeed can also look up the visitor's address and report the result home; neither is asked for.
    expect(asked.every((url) => url.origin === SERVER)).toBe(true)
    expect([...new Set(asked.map((url) => url.pathname))].sort()).toEqual([
      "/backend/empty.php",
      "/backend/garbage.php"
    ])

    await card.getByRole("button", { name: "Stop" }).click()
    await expect(card.getByRole("button", { name: "Start" })).toBeVisible()
    await expect(card).not.toContainText("measuring")
  } finally {
    context.off("request", collect)
    await context.unroute(`${SERVER}/**`)
  }
})

test("a speed test that can't reach its server says so", async ({ context, page, extensionId }) => {
  await context.route(`${SERVER}/**`, (route) => route.abort())

  try {
    await openNewTab(page, extensionId)
    await addWidget(page, "speedtest", "Offline")

    const card = cardByTitle(page, "Offline")
    await card.getByRole("button", { name: "Start" }).click()

    await expect(card.getByRole("alert")).toHaveText("Couldn’t reach speedtest.cesnet.cz.")
    await expect(card.getByRole("button", { name: "Start" })).toBeVisible()
  } finally {
    await context.unroute(`${SERVER}/**`)
  }
})

test("a new tab shows the last speed test, whole even under a title that wraps", async ({
  page,
  extensionId
}) => {
  await openNewTab(page, extensionId)
  await addWidget(page, "speedtest", "The line at the cottage by the lake, as measured")
  await page.evaluate(() => {
    const curve = (value: number) =>
      Array.from({ length: 12 }, (_, index) => ({ t: (index + 1) / 12, value }))

    localStorage.setItem(
      "dayboard-speedtest:speedtest.cesnet.cz",
      JSON.stringify({
        ping: 148,
        jitter: 122,
        download: 1854,
        upload: 42.7,
        downloadCurve: curve(1854),
        uploadCurve: curve(42.7),
        at: Date.now()
      })
    )
  })
  await page.reload()

  const card = cardByTitle(page, "The line at the cottage")
  await expect(card).toContainText("1,854 Mbps")
  await expect(card).toContainText("42.7 Mbps")
  await expect(card.getByRole("img", { name: "Download speed during the test" })).toBeVisible()

  // The last line is the button's, so the card holding it whole is the card holding everything.
  // 320px is the narrowest a page is expected to reflow to, where the server and the numbers wrap as well as the title.
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const spare = await card.evaluate(
      (row) =>
        row.getBoundingClientRect().bottom -
        row.querySelector(".speedtest-footer")!.getBoundingClientRect().bottom
    )
    expect(spare, `${width}px`).toBeGreaterThan(0)
  }
})
