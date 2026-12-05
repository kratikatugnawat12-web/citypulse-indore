import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const MAILHOG_API = process.env.MAILHOG_API_URL || "http://127.0.0.1:8025/api/v2";
const PY_EXE = "d:\\project\\api\\.venv\\Scripts\\python.exe";

interface MailHogMessage {
  Content: {
    Headers: { To?: string[] };
    Body: string;
  };
}

async function waitForVerifyToken(toEmail: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const regex = /verify-email\?token=([A-Za-z0-9_-]+)/;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILHOG_API}/messages`);
    if (res.ok) {
      const data = (await res.json()) as { items?: MailHogMessage[] };
      for (const item of data.items ?? []) {
        const recipients = item.Content.Headers.To ?? [];
        if (recipients.some((r) => r.toLowerCase().includes(toEmail.toLowerCase()))) {
          const decoded = item.Content.Body.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
          const match = decoded.match(regex);
          if (match?.[1]) return match[1];
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for verification mail to ${toEmail}`);
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test.describe("CityPulse Phase 4 UrbanEye, CivicSense, moderation & local data collection", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `reporter.ml.${runId}@indore.example.com`;
  const password = "IndorePhase4!2026";

  test("shows untrained notice on report, routes to moderation, supports officer bulk upload and admin approval", async ({
    page,
  }) => {
    // 1. Sign up & verify via MailHog
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.fill("#full_name", "Riya Verma");
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-confirmation")).toBeVisible();

    const token = await waitForVerifyToken(email);
    await page.goto(`/verify-email?token=${token}`);
    await page.waitForURL("http://localhost:3000/");

    // 2. Submit report on /report with photo + Hinglish note and inspect honest ML preview
    await page.goto("/report", { waitUntil: "networkidle" });
    await page.getByTestId("report-photo-input").setInputFiles({
      name: "indore-waterlogging.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await expect(page.getByTestId("ml-analysis-box")).toBeVisible();
    await expect(page.getByTestId("ml-analysis-box")).toContainText(/not trained yet/i);
    await expect(page.getByTestId("ml-analysis-box")).toContainText(/Routes to moderator queue/i);

    await page.fill("#description", "Yahan sadak par ghutne tak paani bhara hai near hospital");
    await page.locator("#address_hint").focus(); // triggers onBlur analysis on description
    await expect(page.getByTestId("ml-analysis-box")).toContainText("hinglish");
    await expect(page.getByTestId("ml-analysis-box")).toContainText("deep_waterlogging");

    await page.getByTestId("cat-btn-WTR").click();
    await page.getByTestId("report-submit-btn").click();
    await expect(page.getByTestId("report-confirmation")).toBeVisible();
    await expect(page.getByTestId("confirmed-moderation-status")).toContainText(/Pending review/i);

    const shortCode = (await page.getByTestId("confirmed-short-code").textContent())?.trim() || "";
    expect(shortCode).toMatch(/^IND-\d{5}$/);

    // 3. Promote test user to admin so we can verify Officer local data collection + Admin moderation
    execFileSync(PY_EXE, ["-m", "app.cli", "set-role", "--email", email, "--role", "admin"], {
      cwd: "d:\\project\\api",
      stdio: "pipe",
    });

    // Clear session cookies and re-login to obtain a fresh access JWT carrying the admin role
    await page.context().clearCookies();
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.getByTestId("login-submit").click();
    await page.waitForURL("http://localhost:3000/");

    // 4. Open /officer -> Local Data Collection tab -> bulk upload a local Indore WTR photo
    await page.goto("/officer", { waitUntil: "networkidle" });
    await page.getByTestId("officer-tab-collect").click();
    await expect(page.getByTestId("bulk-photos-input")).toBeVisible();

    await page.getByTestId("bulk-label-select").selectOption("WTR");
    await page.getByTestId("bulk-photos-input").setInputFiles({
      name: "indore-local-wtr.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await page.getByTestId("bulk-upload-submit").click();
    await expect(page.getByTestId("bulk-upload-feedback")).toContainText(/Uploaded 1/i);
    await expect(page.getByTestId("training-count-WTR")).not.toContainText(/^WTR0$/);

    // 5. Open /admin -> approve the pending report in Moderator Queue & inspect honest model cards
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-moderation-queue")).toBeVisible();
    await expect(page.getByTestId(`mod-item-${shortCode}`)).toBeVisible();
    await page.getByTestId(`mod-approve-${shortCode}`).click();
    await expect(page.getByTestId("moderation-feedback")).toContainText(`${shortCode} marked approved`);

    await expect(page.getByTestId("admin-models-panel")).toBeVisible();
    await expect(page.getByTestId("model-row-urbaneye")).toContainText(/not_trained/i);
    await expect(page.getByTestId("model-row-civicsense")).toContainText(/not_trained/i);
    await expect(page.getByTestId("model-row-riskcast")).toContainText(/not_trained/i);
  });
});
