import { describe, expect, it } from "vitest";
import {
  assessTourAvalancheRisk,
  parseAvCanPoint,
  parseSlfGeoJson,
  parseVarsomWarning,
  pointInGeoJsonGeometry,
  type AvalancheBulletin,
} from "./avalancheShared";

describe("avalanche engine", () => {
  it("matches coordinates inside Polygon and MultiPolygon NAC forecast zones", () => {
    const saltLakeZone = {
      type: "Polygon",
      coordinates: [
        [
          [-111.9, 40.5],
          [-111.4, 40.5],
          [-111.4, 40.85],
          [-111.9, 40.85],
          [-111.9, 40.5],
        ],
      ],
    };
    expect(pointInGeoJsonGeometry(-111.55, 40.65, saltLakeZone)).toBe(true); // Park City / Wasatch
    expect(pointInGeoJsonGeometry(-110.8, 43.58, saltLakeZone)).toBe(false); // Jackson Hole
  });

  it("cross-checks drawn 3D tour exposure against regional bulletin", () => {
    const bulletin: AvalancheBulletin = {
      zoneName: "Salt Lake",
      centerName: "Utah Avalanche Center",
      centerId: "UAC",
      state: "UT",
      dangerLevel: 3,
      travelAdvice: "Dangerous avalanche conditions on north and east aspects.",
      link: "https://utahavalanchecenter.org",
      startDate: null,
      endDate: null,
      offSeason: false,
      elevationRatings: null,
    };
    const highRisk = assessTourAvalancheRisk(bulletin, { aspect: "N", maxPitchDeg: 38, avyExposurePct: 0.45 });
    expect(highRisk.severity).toBe("high");

    const lowRisk = assessTourAvalancheRisk(bulletin, { aspect: "S", maxPitchDeg: 22, avyExposurePct: 0.04 });
    expect(lowRisk.severity).toBe("low");

    // The center rated the region, not south slopes, so a south-facing route is no safer
    const south = assessTourAvalancheRisk(bulletin, { aspect: "S", maxPitchDeg: 38, avyExposurePct: 0.45 });
    expect(south.severity).toBe("high");
    expect(south.detail).toContain("Utah Avalanche Center rates the region Considerable");

    const highDay = assessTourAvalancheRisk({ ...bulletin, dangerLevel: 4 }, { aspect: "S", maxPitchDeg: 22, avyExposurePct: 0.04 });
    expect(highDay.severity).toBe("caution");
  });

  it("keeps Avalanche Canada's published elevation ratings and parses Norway Varsom payloads", () => {
    const avcan = parseAvCanPoint({
      area: { name: "Sea-to-Sky" },
      url: "https://avalanche.ca/forecasts/sea-to-sky",
      report: {
        title: "Sea-to-Sky",
        highlights: "<p>Watch for wind slabs in the alpine.</p>",
        dangerRatings: [
          {
            ratings: {
              alp: { rating: { value: "considerable" } },
              tln: { rating: { value: "moderate" } },
              btl: { rating: { value: "low" } },
            },
          },
        ],
      },
    });
    expect(avcan?.dangerLevel).toBe(3);
    expect(avcan?.elevationRatings).toEqual({ alpine: 3, treeline: 2, belowTreeline: 1 });
    expect(avcan?.centerName).toBe("Avalanche Canada");

    const varsom = parseVarsomWarning([
      {
        RegionName: "Lyngen",
        DangerLevel: "4",
        MainText: "High danger on north and east slopes due to heavy snowfall.",
      },
    ]);
    expect(varsom?.dangerLevel).toBe(4);
    expect(varsom?.zoneName).toBe("Lyngen");
    expect(varsom?.centerId).toBe("VARSOM");
    expect(varsom?.elevationRatings).toBeNull();
  });

  it("leaves an unrated Avalanche Canada band unrated", () => {
    const b = parseAvCanPoint({
      report: { dangerRatings: [{ ratings: { alp: { rating: { value: "high" } }, tln: { rating: { value: "norating" } } } }] },
    });
    expect(b?.dangerLevel).toBe(4);
    expect(b?.elevationRatings).toEqual({ alpine: 4, treeline: -1, belowTreeline: -1 });
  });

  it("uses the Swiss bulletin whose region contains the mountain, and none outside them all", () => {
    const box = (w: number, s: number, e: number, n: number) => ({
      type: "Polygon",
      coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
    });
    const feed = {
      features: [
        { geometry: box(6, 46.5, 7.2, 47.4), properties: { dangerRatings: [{ mainValue: "low" }] } }, // Jura
        {
          geometry: box(7, 45.8, 8, 46.3), // Valais
          properties: { regions: [{ name: "Zermatt" }], dangerRatings: [{ mainValue: "moderate" }, { mainValue: "high" }], highlights: "<p>Fresh wind slabs.</p>" },
        },
      ],
    };
    const zermatt = parseSlfGeoJson(feed, 45.983, 7.73);
    expect(zermatt?.dangerLevel).toBe(4);
    expect(zermatt?.zoneName).toBe("Zermatt");
    expect(zermatt?.travelAdvice).toBe("Fresh wind slabs.");
    expect(zermatt?.elevationRatings).toBeNull();
    expect(parseSlfGeoJson(feed, 45.9237, 6.8694)).toBeNull(); // Chamonix
    expect(parseSlfGeoJson({ features: [] }, 45.983, 7.73)).toBeNull();
  });
});
