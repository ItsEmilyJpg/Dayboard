import type { BrowserContext } from "@playwright/test"

import { expect, test } from "./fixtures"
import { addWidget, cardByTitle, openNewTab } from "./helpers"

// The two quote hosts are answered from here, so the spec never reaches the network and its numbers are fixed.
const answerQuotes = async (context: BrowserContext) => {
  await context.route("https://query1.finance.yahoo.com/**", (route) =>
    route.fulfill({
      json: {
        chart: {
          result: [
            {
              meta: {
                symbol: "ANT",
                currency: "USD",
                regularMarketPrice: 120,
                chartPreviousClose: 100
              },
              timestamp: [1_700_000_000, 1_700_086_400, 1_700_172_800],
              indicators: { quote: [{ close: [100, 110, 120] }] }
            }
          ]
        }
      }
    })
  )

  await context.route("https://api.frankfurter.dev/**", (route) => {
    const days = Array.from({ length: 200 }, (_, index) => {
      const day = new Date(Date.now() - (199 - index) * 86_400_000)
      // The baht falls from 0.70 to 0.65 crowns across the span, so sending now is cheaper than at its start.
      return {
        date: day.toISOString().slice(0, 10),
        base: "THB",
        quote: "CZK",
        rate: 0.7 - (index / 199) * 0.05
      }
    })

    return route.fulfill({ json: days })
  })
}

test("a stock card shows the price and its change over the period", async ({
  context,
  page,
  extensionId
}) => {
  await answerQuotes(context)
  await openNewTab(page, extensionId)
  await addWidget(page, "stock", "Anthropic")

  const card = cardByTitle(page, "Anthropic")
  await expect(card).toContainText("$120.00")
  await expect(card).toContainText("+20.00%")
  await expect(card.getByRole("img", { name: "ANT price chart" })).toBeVisible()

  await card.getByRole("button", { name: "1Y" }).click()
  await expect(card.getByRole("button", { name: "1Y" })).toHaveAttribute("aria-pressed", "true")
})

test("a currency card says whether sending baht now costs fewer crowns", async ({
  context,
  page,
  extensionId
}) => {
  await answerQuotes(context)
  await openNewTab(page, extensionId)
  await addWidget(page, "currency", "SRS")

  const card = cardByTitle(page, "SRS")
  // 800,000 THB at 0.65 is 520,000 crowns.
  await expect(card).toContainText("520,000")
  await expect(card.getByRole("status")).toContainText("Sending now saves")

  await page.screenshot({ path: "test-results/market-cards.png" })
})

test("a currency card follows the pair chosen in its dialog", async ({
  context,
  page,
  extensionId
}) => {
  await answerQuotes(context)
  const asked: string[] = []
  page.on("request", (request) => {
    if (request.url().startsWith("https://api.frankfurter.dev/")) {
      asked.push(request.url())
    }
  })
  await openNewTab(page, extensionId)

  await page.getByRole("button", { name: "Add widget" }).click()
  await page.getByRole("button", { name: "Add currency" }).click()
  await page.getByLabel("Name").fill("Euros")
  // Found by role: the label wraps its select, so its text runs on into every currency on offer and never matches the word exactly.
  const dialog = page.getByRole("dialog", { name: "Add currency" })
  await dialog.getByRole("combobox", { name: "From", exact: true }).selectOption("EUR")
  await dialog.getByRole("combobox", { name: "To", exact: true }).selectOption("USD")
  await page.getByRole("button", { name: "Save currency" }).click()
  await page.getByRole("dialog").waitFor({ state: "hidden" })

  const card = cardByTitle(page, "Euros")
  await expect(card).toContainText("€800,000 at")
  await expect(card.getByRole("img", { name: "EUR to USD rate chart" })).toBeVisible()
  expect(asked.some((url) => url.includes("base=EUR&quotes=USD"))).toBe(true)
})

test("a card whose source is down says so instead of staying blank", async ({
  context,
  page,
  extensionId
}) => {
  await context.route("https://query1.finance.yahoo.com/**", (route) =>
    route.fulfill({ status: 429, body: "Too Many Requests" })
  )
  await openNewTab(page, extensionId)
  await addWidget(page, "stock", "Down")

  await expect(cardByTitle(page, "Down")).toContainText("Unavailable")
})
