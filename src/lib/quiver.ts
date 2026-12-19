import "server-only";
import { sanitizeProductUrl } from "./affiliates";
import { prisma } from "./db";
import {
  computeGearWear,
  isGearKind,
  isMaintenanceKind,
  type GearItemView,
  type GearKind,
  type MaintenanceKind,
} from "./quiverShared";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const optInt = (v: unknown, min: number, max: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= min && r <= max ? r : null;
};

const optFloat = (v: unknown, min: number, max: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return n >= min && n <= max ? Math.round(n * 10) / 10 : null;
};

const optText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

export async function userQuiver(userId: string): Promise<GearItemView[]> {
  const items = await prisma.gearItem.findMany({
    where: { userId },
    orderBy: [{ retired: "asc" }, { isDefault: "desc" }, { createdAt: "asc" }],
    include: {
      logs: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] },
      days: { where: { flagged: false }, select: { localDate: true, verticalM: true, distanceM: true } },
    },
  });

  return items.map((g) => {
    const wear = computeGearWear({ retired: g.retired, days: g.days, logs: g.logs });
    return {
      id: g.id,
      name: g.name,
      kind: isGearKind(g.kind) ? g.kind : "ski",
      brand: g.brand,
      lengthCm: g.lengthCm,
      waistMm: g.waistMm,
      din: g.din,
      bslMm: g.bslMm,
      isDefault: g.isDefault,
      retired: g.retired,
      productUrl: g.productUrl,
      ...wear,
      logs: g.logs.map((l) => ({
        id: l.id,
        kind: isMaintenanceKind(l.kind) ? l.kind : "wax",
        date: l.date,
        notes: l.notes,
      })),
    };
  });
}

export interface CreateGearInput {
  name: unknown;
  kind?: unknown;
  brand?: unknown;
  lengthCm?: unknown;
  waistMm?: unknown;
  din?: unknown;
  bslMm?: unknown;
  isDefault?: unknown;
  productUrl?: unknown;
}

export async function createGearItem(userId: string, input: CreateGearInput) {
  const name = optText(input.name, 80);
  if (!name) return { error: "Name is required." as const };
  const kind: GearKind = isGearKind(input.kind) ? input.kind : "ski";

  return prisma.$transaction(async (tx) => {
    const activeCount = await tx.gearItem.count({ where: { userId, retired: false } });
    const makeDefault = input.isDefault === true || activeCount === 0;
    if (makeDefault) {
      await tx.gearItem.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    }
    const item = await tx.gearItem.create({
      data: {
        userId,
        name,
        kind,
        brand: optText(input.brand, 60),
        lengthCm: optInt(input.lengthCm, 80, 230),
        waistMm: optInt(input.waistMm, 50, 320),
        din: optFloat(input.din, 0.5, 20),
        bslMm: optInt(input.bslMm, 200, 380),
        productUrl: sanitizeProductUrl(input.productUrl),
        isDefault: makeDefault,
      },
    });
    return { item };
  });
}

export interface UpdateGearPatch {
  name?: unknown;
  kind?: unknown;
  brand?: unknown;
  lengthCm?: unknown;
  waistMm?: unknown;
  din?: unknown;
  bslMm?: unknown;
  isDefault?: unknown;
  retired?: unknown;
  productUrl?: unknown;
}

export async function updateGearItem(userId: string, id: string, patch: UpdateGearPatch) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.gearItem.findFirst({ where: { id, userId } });
    if (!existing) return null;

    const data: Record<string, unknown> = {};
    if (patch.name !== undefined) {
      const name = optText(patch.name, 80);
      if (!name) return null;
      data.name = name;
    }
    if (patch.kind !== undefined && isGearKind(patch.kind)) data.kind = patch.kind;
    if (patch.brand !== undefined) data.brand = optText(patch.brand, 60);
    if (patch.lengthCm !== undefined) data.lengthCm = optInt(patch.lengthCm, 80, 230);
    if (patch.waistMm !== undefined) data.waistMm = optInt(patch.waistMm, 50, 320);
    if (patch.din !== undefined) data.din = optFloat(patch.din, 0.5, 20);
    if (patch.bslMm !== undefined) data.bslMm = optInt(patch.bslMm, 200, 380);
    if (patch.productUrl !== undefined) data.productUrl = sanitizeProductUrl(patch.productUrl);
    if (typeof patch.retired === "boolean") {
      data.retired = patch.retired;
      if (patch.retired) data.isDefault = false;
    }
    if (patch.isDefault === true && data.retired !== true && !existing.retired) {
      await tx.gearItem.updateMany({ where: { userId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
      data.isDefault = true;
    } else if (patch.isDefault === false) {
      data.isDefault = false;
    }

    return tx.gearItem.update({ where: { id }, data });
  });
}

export async function deleteGearItem(userId: string, id: string) {
  const res = await prisma.gearItem.deleteMany({ where: { id, userId } });
  return res.count > 0;
}

export async function addMaintenanceLog(userId: string, gearId: string, input: { kind: unknown; date: unknown; notes?: unknown }) {
  if (!isMaintenanceKind(input.kind)) return { error: "Kind must be wax, edge, tune, or storage_wax." as const };
  const date = typeof input.date === "string" && DATE_RE.test(input.date) ? input.date : null;
  if (!date) return { error: "Date must be YYYY-MM-DD." as const };
  const gear = await prisma.gearItem.findFirst({ where: { id: gearId, userId }, select: { id: true } });
  if (!gear) return { error: "Not found." as const, status: 404 as const };
  const log = await prisma.maintenanceLog.create({
    data: {
      gearId,
      kind: input.kind as MaintenanceKind,
      date,
      notes: optText(input.notes, 200),
    },
  });
  return { log };
}

export async function setDayGear(userId: string, dayId: string, gearId: string | null) {
  const day = await prisma.skiDay.findFirst({ where: { id: dayId, userId }, select: { id: true } });
  if (!day) return { ok: false as const, status: 404 as const };
  if (gearId !== null) {
    const gear = await prisma.gearItem.findFirst({ where: { id: gearId, userId }, select: { id: true } });
    if (!gear) return { ok: false as const, status: 404 as const };
  }
  await prisma.skiDay.update({ where: { id: dayId }, data: { gearId } });
  return { ok: true as const };
}
