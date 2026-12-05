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

test.describe("CityPulse Phase 5 RiskCast and PriorityAI workflows", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `reporter.p5.${runId}@indore.example.com`;
  const password = "IndorePhase5!2026";

  test("displays honest RiskCast empty state on CityTwin, PriorityAI breakdown on Officer Queue, and Admin weight editor", async ({
    page,
  }) => {
    // 1. CityTwin RiskCast toggle shows honest NOT TRAINED status and '--' KPI
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("kpi-hex-risk")).toHaveText("--");
    await page.getByLabel("RiskCast H3").check();
    await expect(page.getByTestId("riskcast-status-panel")).toBeVisible();
    await expect(page.getByTestId("riskcast-status-panel")).toContainText(/NOT TRAINED/i);

    // 2. Sign up, verify via MailHog, promote to admin and re-login
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.fill("#full_name", "Karan Joshi");
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-confirmation")).toBeVisible();

    const token = await waitForVerifyToken(email);
    await page.goto(`/verify-email?token=${token}`);
    await page.waitForURL("http://localhost:3000/");

    execFileSync(PY_EXE, ["-m", "app.cli", "set-role", "--email", email, "--role", "admin"], {
      cwd: "d:\\project\\api",
      stdio: "pipe",
    });
    await page.context().clearCookies();
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.getByTestId("login-submit").click();
    await page.waitForURL("http://localhost:3000/");

    // 3. Officer Queue defaults to PriorityAI sorting and displays transparent score breakdown
    await page.goto("/officer", { waitUntil: "networkidle" });
    await expect(page.getByTestId("officer-sort-select")).toHaveValue("priority");
    await expect(page.getByTestId("priority-breakdown-card")).toBeVisible();
    await expect(page.getByTestId("priority-breakdown-card")).toContainText("Severity");
    await expect(page.getByTestId("priority-breakdown-card")).toContainText("OSM Proximity");
    await expect(page.getByTestId("priority-breakdown-card")).toContainText("RiskCast 48h");

    // 4. Admin Console: RiskCast scoring button + PriorityAI weights editor
    await page.goto("/admin", { waitUntil: "networkidle" });
    await page.getByTestId("admin-run-riskcast-btn").click();
    await expect(page.getByTestId("admin-riskcast-feedback")).toContainText(/not trained/i);

    await page.getByTestId("priority-weight-severity").fill("40");
    await page.getByTestId("priority-weight-reporters").fill("25");
    await page.getByTestId("priority-weight-criticality").fill("15");
    await page.getByTestId("priority-weight-age").fill("10");
    await page.getByTestId("priority-weight-hex_risk").fill("10");
    await page.getByTestId("priority-weights-save").click();
    await expect(page.getByTestId("priority-weights-feedback")).toContainText("Sev 40%");

    // Restore clean defaults (30/20/20/15/15)
    await page.getByTestId("priority-weight-severity").fill("30");
    await page.getByTestId("priority-weight-reporters").fill("20");
    await page.getByTestId("priority-weight-criticality").fill("20");
    await page.getByTestId("priority-weight-age").fill("15");
    await page.getByTestId("priority-weight-hex_risk").fill("15");
    await page.getByTestId("priority-weights-save").click();
    await expect(page.getByTestId("priority-weights-feedback")).toContainText("Sev 30%");
  });
});
