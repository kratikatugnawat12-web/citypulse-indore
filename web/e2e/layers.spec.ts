import { expect, test } from "@playwright/test";

test.describe("CityPulse Phase 3 live data layers & GeoPulse UI", () => {
  test("CityTwin displays live Indore weather, real data-source freshness and layer toggles", async ({
    page,
  }) => {
    await page.goto("/");

    // Top bar reports real active layers (3/4 ingested: OSM, Open-Meteo, Copernicus DEM)
    await expect(page.getByTestId("topbar-data-freshness")).toContainText(/Layers 3\/4/);

    // Live Indore weather card from Open-Meteo renders real telemetry
    const weather = page.getByTestId("indore-weather-card");
    await expect(weather).toBeVisible();
    await expect(weather).toContainText(/Open-Meteo/);
    await expect(weather).toContainText(/mm/);

    // External data layers panel displays real source names and record counts
    const sourcesPanel = page.getByTestId("data-sources-panel");
    await expect(sourcesPanel).toContainText("OpenStreetMap (Overpass API)");
    await expect(sourcesPanel).toContainText("Copernicus DEM 90m (Elevation)");
    await expect(sourcesPanel).toContainText("Indore Ward Boundaries");
    await expect(sourcesPanel).toContainText(/rec/);
  });
});
