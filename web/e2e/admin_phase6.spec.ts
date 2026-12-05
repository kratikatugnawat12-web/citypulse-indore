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

test.describe("CityPulse Phase 6 Admin users and role management", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const adminEmail = `admin.p6.${runId}@indore.example.com`;
  const citizenEmail = `citizen.p6.${runId}@indore.example.com`;
  const password = "IndorePhase6!2026";

  test("admin lists real users, promotes citizen to field_officer, disables/re-enables them, and cannot modify self", async ({
    page,
  }) => {
    // 1. Create a citizen account via real signup + MailHog verification
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.fill("#full_name", "Sonal Patidar");
    await page.fill("#email", citizenEmail);
    await page.fill("#password", password);
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-confirmation")).toBeVisible();
    const citToken = await waitForVerifyToken(citizenEmail);
    await page.goto(`/verify-email?token=${citToken}`);
    await page.waitForURL("http://localhost:3000/");

    // 2. Create an admin account via CLI and log in
    execFileSync(
      PY_EXE,
      [
        "-m",
        "app.cli",
        "create-user",
        "--email",
        adminEmail,
        "--name",
        "Phase6 Admin",
        "--role",
        "admin",
        "--password",
        password,
      ],
      { cwd: "d:\\project\\api", stdio: "pipe" },
    );

    await page.context().clearCookies();
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.fill("#email", adminEmail);
    await page.fill("#password", password);
    await page.getByTestId("login-submit").click();
    await page.waitForURL("http://localhost:3000/");

    // 3. Open /admin and verify Users & Role Management table
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-users-panel")).toBeVisible();
    await expect(page.getByTestId(`admin-user-row-${adminEmail}`)).toBeVisible();
    await expect(page.getByTestId(`admin-user-role-${adminEmail}`)).toBeDisabled();
    await expect(page.getByTestId(`admin-user-toggle-${adminEmail}`)).toBeDisabled();

    // Search for the citizen and promote to field_officer
    await page.getByTestId("admin-users-search").fill(citizenEmail);
    await expect(page.getByTestId(`admin-user-row-${citizenEmail}`)).toBeVisible();
    await page.getByTestId(`admin-user-role-${citizenEmail}`).selectOption("field_officer");
    await expect(page.getByTestId("admin-users-feedback")).toContainText("role=field_officer");

    // Disable and re-enable the citizen account
    await page.getByTestId(`admin-user-toggle-${citizenEmail}`).click();
    await expect(page.getByTestId("admin-users-feedback")).toContainText("active=no");
    await page.getByTestId(`admin-user-toggle-${citizenEmail}`).click();
    await expect(page.getByTestId("admin-users-feedback")).toContainText("active=yes");
  });
});
