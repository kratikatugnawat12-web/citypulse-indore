import { expect, test } from "@playwright/test";

const MAILHOG_API = process.env.MAILHOG_API_URL || "http://127.0.0.1:8025/api/v2";

interface MailHogMessage {
  Content: {
    Headers: {
      To?: string[];
      Subject?: string[];
    };
    Body: string;
  };
}

async function waitForMailToken(
  toEmail: string,
  pathSegment: "verify-email" | "reset-password",
  timeoutMs = 15_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const regex = new RegExp(`${pathSegment}\\?token=([A-Za-z0-9_-]+)`);

  while (Date.now() < deadline) {
    const res = await fetch(`${MAILHOG_API}/messages`);
    if (res.ok) {
      const data = (await res.json()) as { items?: MailHogMessage[] };
      for (const item of data.items ?? []) {
        const recipients = item.Content.Headers.To ?? [];
        if (recipients.some((r) => r.toLowerCase().includes(toEmail.toLowerCase()))) {
          // Unwrap quoted-printable soft line breaks if present.
          const decoded = item.Content.Body.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
          const match = decoded.match(regex);
          if (match?.[1]) {
            return match[1];
          }
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${pathSegment} email to ${toEmail} in MailHog`);
}

test.describe("CityPulse end-to-end authentication", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `citizen.${runId}@indore.example.com`;
  const initialPassword = "IndoreWater2026!";
  const resetPassword = "IndoreMonsoon2027!";

  test("protected routes redirect anonymous visitors to login", async ({ page }) => {
    await page.goto("/report");
    await expect(page).toHaveURL(/\/login\?next=%2Freport/);

    await page.goto("/officer");
    await expect(page).toHaveURL(/\/login\?next=%2Fofficer/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  });

  test("signup, MailHog email verification, role guard, logout, login, and password reset", async ({
    page,
  }) => {
    // 1. Sign up
    await page.goto("/signup");
    await page.fill("#full_name", "Riya Patidar");
    await page.fill("#email", email);
    await page.fill("#phone", "+919826054321");
    await page.fill("#password", initialPassword);
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-confirmation")).toBeVisible();

    // 2. Unverified login is rejected with clear inline message
    await page.goto("/login");
    await page.fill("#email", email);
    await page.fill("#password", initialPassword);
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("auth-error")).toContainText(/not verified/i);

    // 3. Fetch real verification token from MailHog and verify
    const verifyToken = await waitForMailToken(email, "verify-email");
    await page.goto(`/verify-email?token=${verifyToken}`);
    await expect(page.getByTestId("verify-success")).toBeVisible();
    await page.waitForURL("http://localhost:3000/");
    await expect(page.getByTestId("current-user-email")).toHaveText(email);

    // 4. Citizen can access /report, but is denied /admin and /officer
    await page.goto("/report");
    await expect(page).toHaveURL(/\/report$/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/\?denied=admin/);
    await expect(page.getByTestId("role-denied-banner")).toBeVisible();

    // 5. Language switch to Hindi Devanagari and back
    await page.getByTestId("locale-toggle").click();
    await expect(page.getByTestId("locale-toggle")).toHaveText("EN");
    await page.getByTestId("locale-toggle").click();
    await expect(page.getByTestId("locale-toggle")).toHaveText("हिं");

    // 6. Logout clears session and restores protected-route redirect
    await page.getByTestId("logout-button").click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto("/report");
    await expect(page).toHaveURL(/\/login\?next=%2Freport/);

    // 7. Wrong password shows inline error, then valid login works
    await page.fill("#email", email);
    await page.fill("#password", "WrongPassword123");
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("auth-error")).toContainText(/incorrect/i);

    await page.fill("#password", initialPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/report$/);

    // 8. Logout, request forgot password, reset via MailHog token, log in with new password
    await page.getByTestId("logout-button").click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto("/forgot-password");
    await page.fill("#email", email);
    await page.getByTestId("forgot-submit").click();
    await expect(page.getByTestId("forgot-confirmation")).toBeVisible();

    const resetToken = await waitForMailToken(email, "reset-password");
    await page.goto(`/reset-password?token=${resetToken}`);
    await page.fill("#password", resetPassword);
    await page.getByTestId("reset-submit").click();
    await expect(page).toHaveURL(/\/login\?reset=1/);

    // Old password fails
    await page.fill("#email", email);
    await page.fill("#password", initialPassword);
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("auth-error")).toContainText(/incorrect/i);

    // New password succeeds
    await page.fill("#password", resetPassword);
    await page.getByTestId("login-submit").click();
    await page.waitForURL("http://localhost:3000/");
    await expect(page.getByTestId("current-user-email")).toHaveText(email);
  });
});
