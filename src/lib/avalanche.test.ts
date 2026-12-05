import { describe, expect, it } from "vitest";
import {
  assessTourAvalancheRisk,
  buildDangerRose,
  parseAvCanPoint,
  parseCaamlV6Bulletin,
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

  it("builds aspect/elevation danger rose emphasizing mentioned aspects", () => {
    const rose = buildDangerRose(3, "Dangerous wind-loaded slabs on north and east aspects at upper elevations.");
    expect(rose.upper.N).toBe(3);
    expect(rose.upper.E).toBe(3);
    expect(rose.upper.S).toBe(2);
    expect(rose.lower.S).toBe(1);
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
      rose: buildDangerRose(3, "Dangerous avalanche conditions on north and east aspects."),
    };
    const highRisk = assessTourAvalancheRisk(bulletin, { aspect: "N", maxPitchDeg: 38, avyExposurePct: 0.45 });
    expect(highRisk.severity).toBe("high");

    const lowRisk = assessTourAvalancheRisk(bulletin, { aspect: "S", maxPitchDeg: 22, avyExposurePct: 0.04 });
    expect(lowRisk.severity).toBe("low");
  });

  it("parses Avalanche Canada, EAWS CAAML v6 (SLF/ALBINA), and Norway Varsom payloads", () => {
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
        problems: [{ data: { aspects: ["N", "NE", "E"] } }],
      },
    });
    expect(avcan?.dangerLevel).toBe(3);
    expect(avcan?.rose.upper.N).toBe(3);
    expect(avcan?.rose.upper.S).toBe(2);
    expect(avcan?.rose.lower.N).toBe(1);
    expect(avcan?.centerName).toBe("Avalanche Canada");

    const caaml = parseCaamlV6Bulletin(
      {
        bulletins: [
          {
            regions: [{ regionID: "CH-4211", name: "Valais" }],
            dangerRatings: [{ mainValue: "considerable" }, { mainValue: "moderate" }],
            avalancheProblems: [{ aspects: ["N", "NW"] }],
            avalancheActivity: { highlights: "Fresh wind-drifted snow on steep shady slopes." },
          },
        ],
      },
      {
        centerName: "SLF Switzerland",
        centerId: "SLF",
        sourceLabel: "SLF (CC BY 4.0)",
        fallbackLink: "https://www.slf.ch",
        regionPrefix: "CH-",
      },
    );
    expect(caaml?.dangerLevel).toBe(3);
    expect(caaml?.zoneName).toBe("Valais");
    expect(caaml?.rose.upper.N).toBe(3);
    expect(caaml?.rose.upper.S).toBe(2);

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
  });
});
