import { expect, test } from "@playwright/test";

test("first message can retrieve an uploaded document and survives reload", async ({ page }) => {
  await page.goto("/");
  const uploaded = page.waitForResponse((response) =>
    response.url().endsWith("/upload") && response.request().method() === "POST",
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "aurora.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Aurora parte il 15 marzo."),
  });
  expect((await uploaded).ok()).toBeTruthy();

  await page.getByRole("textbox", { name: "Messaggio" }).fill("Quando parte il progetto?");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByText("Aurora parte il 15 marzo.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]+$/);
  await page.reload();
  await expect(page.getByText("Aurora parte il 15 marzo.", { exact: true })).toBeVisible();
});
