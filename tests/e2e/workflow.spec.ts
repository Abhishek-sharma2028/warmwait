import { expect, test, type Page } from "@playwright/test";

async function createToken(page: Page, alias: string, department = "ortho") {
  await page.goto("/patient/check-in");
  await page.getByLabel("Department").selectOption(department);
  await page.getByLabel("Patient alias").fill(alias);
  await page.getByRole("button", { name: "Create my queue token" }).click();
  await expect(
    page.getByRole("heading", { name: "Your queue status" }),
  ).toBeVisible();
  return (await page.locator(".token-number").textContent())!;
}
test("patient and staff synchronize through reservation, disruption and consultation", async ({
  browser,
  baseURL,
}) => {
  const patientContext = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  const staffContext = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  const patient = await patientContext.newPage();
  const staff = await staffContext.newPage();
  const token = await createToken(patient, "Asha Browser");
  await staff.goto("/staff/queue");
  await expect(
    staff.getByRole("heading", { name: "Staff sign-in" }),
  ).toBeVisible();
  await staff.getByLabel("Username").fill("admin");
  await staff.getByLabel("Password").fill("WarmWait-local-only!");
  await staff.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    staff.getByRole("heading", { name: "Operations overview" }),
  ).toBeVisible();
  await staff.getByLabel("Winter mode").selectOption("on");
  await expect(staff.getByText("Winter mode active")).toBeVisible();
  await staff.getByRole("link", { name: "Queue", exact: true }).click();
  await expect(staff.getByText(token, { exact: true })).toBeVisible();
  await staff.getByRole("link", { name: "Seating", exact: true }).click();
  await staff.getByRole("button", { name: "Allocate next group" }).click();
  await expect(
    patient.getByRole("button", { name: "Confirm seat" }),
  ).toBeVisible();
  await patient.getByRole("button", { name: "Confirm seat" }).click();
  await expect(
    patient.getByText("Seat confirmed", { exact: true }),
  ).toBeVisible();
  await staff.getByRole("link", { name: "Doctors", exact: true }).click();
  const ortho = staff
    .locator("article")
    .filter({ has: staff.getByRole("heading", { name: "Dr. Isha Sen" }) });
  await ortho.getByRole("button", { name: "Mark unavailable" }).click();
  await expect(
    patient.getByText("Dr. Isha Sen is temporarily unavailable.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    patient.locator(".status-metrics .metric").nth(1).getByText("—"),
  ).toBeVisible();
  await ortho.getByRole("button", { name: "Restore availability" }).click();
  await staff.getByRole("link", { name: "Queue", exact: true }).click();
  await staff.getByRole("button", { name: "Manage " + token }).click();
  await staff.getByRole("button", { name: "Call patient" }).click();
  await expect(
    staff.getByRole("button", { name: "Start consultation" }),
  ).toBeVisible();
  await staff.getByRole("button", { name: "Start consultation" }).click();
  await staff.getByRole("button", { name: "Complete consultation" }).click();
  await expect(
    patient.getByText("Your consultation is complete.", { exact: true }),
  ).toBeVisible();
  await patient.reload();
  await expect(patient.getByText(token, { exact: true })).toBeVisible();
  await expect(
    patient.getByText("No seats assigned.", { exact: false }),
  ).toBeVisible();
  const another = await createToken(patient, "Ishaan Browser");
  await staff.getByRole("link", { name: "Seating", exact: true }).click();
  await staff.getByRole("button", { name: "Allocate next group" }).click();
  await expect(
    patient.getByRole("button", { name: "Confirm seat" }),
  ).toBeVisible();
  await expect(patient.getByText(another, { exact: true })).toBeVisible();
  await patientContext.setOffline(true);
  await expect(
    patient.getByRole("alert").filter({ hasText: "Offline" }),
  ).toBeVisible();
  await expect(
    patient.getByRole("button", { name: "Confirm seat" }),
  ).toBeDisabled();
  await patientContext.setOffline(false);
  await expect(
    patient.getByRole("button", { name: "Confirm seat" }),
  ).toBeEnabled();
  expect(
    await patient.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await staff.goto("/admin/audit");
  await expect(staff.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(
    staff.getByRole("cell", { name: "complete", exact: true }),
  ).toBeVisible();
  await patientContext.close();
  await staffContext.close();
});
test("public navigation, validation, Hindi, desktop layout and simulation export", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Wait for your turn, not in the cold." }),
  ).toBeVisible();
  await expect(
    page.getByAltText(
      "Two visitors in a warm hospital waiting lounge beside a frost-covered window",
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1440);
  await page.screenshot({
    path: ".local/screenshots/landing.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Join a queue" }).click();
  await page.getByRole("button", { name: "Create my queue token" }).click();
  await expect(page).toHaveURL(/\/patient\/check-in/);
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await expect(page.getByLabel("मरीज़ का डेमो नाम")).toBeVisible();
  await page.getByRole("link", { name: "Simulation Lab", exact: true }).click();
  await page.getByRole("button", { name: "Run comparison" }).click();
  await expect(
    page.getByRole("heading", { name: "Compare all metrics" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Outdoor person-minutes" }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("warmwait-seed-26017.csv");
  await page.screenshot({
    path: ".local/screenshots/simulation.png",
    fullPage: true,
  });
  await page.goto("/unmapped");
  await expect(
    page.getByRole("heading", { name: "This page could not be found." }),
  ).toBeVisible();
});
