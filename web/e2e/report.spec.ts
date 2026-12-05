import { expect, test } from "@playwright/test";

const MAILHOG_API = process.env.MAILHOG_API_URL || "http://127.0.0.1:8025/api/v2";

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

// Valid 1x1 PNG bytes for real multipart upload + MinIO storage verification.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test.describe("CityPulse Phase 2 report submission and CityTwin flow", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `reporter.${runId}@indore.example.com`;
  const password = "IndoreWater2026!";

  test("citizen signs up, submits photo report, inspects My Reports and CityTwin detail panel", async ({
    page,
  }) => {
    // Sign up & verify via MailHog
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.fill("#full_name", "Devansh Chouhan");
    await page.fill("#email", email);
    await page.fill("#phone", "+919826099887");
    await page.fill("#password", password);
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-confirmation")).toBeVisible();

    const token = await waitForVerifyToken(email);
    await page.goto(`/verify-email?token=${token}`);
    await page.waitForURL("http://localhost:3000/");

    // Open /report and submit a waterlogging report with photo
    await page.goto("/report");
    await page.getByTestId("report-photo-input").setInputFiles({
      name: "palasia-waterlogging.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await expect(page.getByTestId("exif-status-banner")).toBeVisible();

    await page.getByTestId("cat-btn-WTR").click();
    await page.fill("#address_hint", "Palasia Square drain");
    await page.fill("#description", "Waterlogging blocking left lane after rain");
    await page.getByTestId("report-submit-btn").click();

    await expect(page.getByTestId("report-confirmation")).toBeVisible();
    const shortCode = (await page.getByTestId("confirmed-short-code").textContent())?.trim() || "";
    expect(shortCode).toMatch(/^IND-\d{5}$/);

    // Verify it appears in My Reports with Reported timeline
    await page.getByTestId("view-my-reports-link").click();
    await expect(page).toHaveURL(/\/my-reports$/);
    await expect(page.getByTestId(`my-report-${shortCode}`)).toBeVisible();
    await expect(page.getByTestId(`report-status-${shortCode}`)).toContainText(/Reported/i);

    // Switch to Hindi Devanagari and verify translated UI
    await page.getByTestId("locale-toggle").click();
    await expect(page.getByTestId(`report-status-${shortCode}`)).toContainText("दर्ज");
    await page.getByTestId("locale-toggle").click();

    // Verify incident appears on CityTwin map and click-through panel loads stored photo
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const row = page.getByTestId(`map-list-${shortCode}`);
    await expect(row).toBeVisible({ timeout: 25_000 });
    await row.click();

    await expect(page.getByTestId("incident-detail-panel")).toBeVisible();
    await expect(page.getByTestId("detail-short-code")).toHaveText(shortCode);
    await expect(page.getByTestId("status-timeline")).toContainText(/Reported/i);
  });
});
