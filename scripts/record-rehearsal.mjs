import { copyFile, mkdir, rm } from "node:fs/promises";
import { chromium } from "@playwright/test";

const directory = ".local/rehearsal";
const baseURL = process.env.WARMWAIT_REHEARSAL_URL ?? "http://localhost:5173";
const url = new URL(baseURL);
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw new Error(
    "This rehearsal records the local synthetic environment only.",
  );
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const viewport = { width: 1280, height: 800 };
const context = await browser.newContext({
  baseURL,
  viewport,
  recordVideo: { dir: directory, size: viewport },
});
const page = await context.newPage();
const video = page.video();
const hold = (ms = 1600) => new Promise((resolve) => setTimeout(resolve, ms));
const button = (name) => page.getByRole("button", { name, exact: true });
const link = (name) => page.getByRole("link", { name, exact: true });

try {
  await page.goto("/");
  await page
    .getByRole("heading", { name: "Wait for your turn, not in the cold." })
    .waitFor();
  await hold(2300);
  await link("Join a queue").click();
  await page.getByLabel("Department").selectOption("ortho");
  await page.getByLabel("Patient alias").fill("Asha Rehearsal");
  await page.getByLabel("People in your group").fill("2");
  await page.getByLabel("My group needs an accessible seat").check();
  await hold();
  await button("Create my queue token").click();
  await page.getByRole("heading", { name: "Your queue status" }).waitFor();
  const token = (await page.locator(".token-number").textContent()).trim();
  await hold();
  await link("Staff portal").click();
  await page.getByLabel("Username").fill("staff");
  await page
    .getByLabel("Password")
    .fill(process.env.LOCAL_STAFF_PASSWORD ?? "WarmWait-local-only!");
  await button("Sign in").click();
  await page.getByRole("heading", { name: "Operations overview" }).waitFor();
  await page.getByLabel("Winter mode").selectOption("on");
  await page.getByText("Winter mode active", { exact: true }).waitFor();
  await hold();
  await link("Seating").click();
  const choice = page.getByLabel("Choose a waiting group");
  const option = choice.locator("option").filter({ hasText: token });
  await option.waitFor({ state: "attached" });
  await choice.selectOption(await option.getAttribute("value"));
  await button("Allocate selected").click();
  await page.getByText("Change saved.", { exact: true }).waitFor();
  await hold();
  await page.goto("/patient/status");
  await button("Confirm seat").click();
  await page.getByText("Seat confirmed", { exact: true }).waitFor();
  await hold();
  await page.goto("/staff/doctors");
  const doctor = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Dr. Isha Sen" }) });
  await doctor.getByRole("button", { name: "Mark unavailable" }).click();
  await doctor.getByRole("button", { name: "Restore availability" }).waitFor();
  await hold();
  await page.goto("/patient/status");
  await page
    .getByText("Dr. Isha Sen is temporarily unavailable.", { exact: false })
    .waitFor();
  await hold();
  await page.goto("/staff/doctors");
  await doctor.getByRole("button", { name: "Restore availability" }).click();
  await doctor.getByRole("button", { name: "Mark unavailable" }).waitFor();
  await link("Queue").click();
  await button("Manage " + token).click();
  await button("Call patient").click();
  await button("Start consultation").click();
  await hold();
  await button("Complete consultation").click();
  await page.getByText("Change saved.", { exact: true }).waitFor();
  await page.goto("/patient/status");
  await page
    .getByText("Your consultation is complete.", { exact: true })
    .waitFor();
  await hold(2000);
  await link("Simulation Lab").click();
  await button("Run comparison").click();
  await page.getByRole("heading", { name: "Outdoor person-minutes" }).waitFor();
  await hold(2800);
  await page
    .getByRole("heading", { name: "Compare all metrics" })
    .scrollIntoViewIfNeeded();
  await hold(2600);
} finally {
  await context.close();
  await browser.close();
}
const original = await video.path();
await copyFile(original, directory + "/warmwait-local-rehearsal.webm");
await rm(original, { force: true });
console.log(directory + "/warmwait-local-rehearsal.webm");
