/**
 * Containers (`/containers`), the stuffing events that load bookings into
 * them (`/stuffings`), and the packing lists (`/packages`) that decide when a
 * booking is ready to stuff.
 */
import { api } from "@/api/client";
import { API_ENDPOINTS } from "@/api/endpoints";
import type { BackendDoc, BookingPackage, Container, Stuffing } from "@/types";
import { itemFrom, listFrom, num, refId, str } from "./mappers";

/** The status text the backend sent (`containerStatus`, else a string `status`), lower-cased; "" when none. */
function rawContainerStatus(doc: BackendDoc): string {
  const raw = doc.containerStatus ?? (typeof doc.status === "string" ? doc.status : undefined);
  return str(raw).trim().toLowerCase();
}

/** Normalises the status ("active", "STUFFED"…); a deactivated record (`status: false`) is always Inactive. */
function containerStatusOf(doc: BackendDoc): Container["status"] {
  if (doc.status === false) return "Inactive";
  const raw = rawContainerStatus(doc);
  if (raw === "stuffed") return "Stuffed";
  if (raw === "inactive") return "Inactive";
  return "Active";
}

export function toContainer(doc: BackendDoc): Container {
  return {
    id: doc._id,
    code: str(doc.containerCode ?? doc._id),
    status: containerStatusOf(doc),
    company: str(doc.company),
    stuffingCode: doc.stuffingCode ? str(doc.stuffingCode) : undefined,
    stuffingDate: str(doc.stuffingDate),
    cutOffDate: doc.cutOffDate ? str(doc.cutOffDate) : undefined,
    etaCok: doc.etaCok ? str(doc.etaCok) : undefined,
    etdCok: doc.etdCok ? str(doc.etdCok) : undefined,
    etaUae: doc.etaUae ? str(doc.etaUae) : undefined,
  };
}

function toStuffing(doc: BackendDoc): Stuffing {
  return {
    id: doc._id,
    container: refId(doc.container),
    bookings: Array.isArray(doc.bookings) ? (doc.bookings as unknown[]).map(refId) : [],
    date: str(doc.date),
  };
}

function toPackage(doc: BackendDoc): BookingPackage {
  const bundles = Array.isArray(doc.bundles) ? (doc.bundles as BackendDoc[]) : [];
  return {
    id: doc._id,
    booking: refId(doc.booking),
    bundles: bundles.map((b) => ({ id: str(b._id), bundleNo: num(b.bundleNo) })),
  };
}

export const containerService = {
  async list(): Promise<Container[]> {
    const { data } = await api.get(API_ENDPOINTS.CONTAINERS.BASE);
    return listFrom(data, "containerList").map(toContainer);
  },
  async listStuffings(): Promise<Stuffing[]> {
    const { data } = await api.get(API_ENDPOINTS.STUFFINGS.BASE);
    return listFrom(data, "stuffingList").map(toStuffing);
  },
  async listPackages(): Promise<BookingPackage[]> {
    const { data } = await api.get(API_ENDPOINTS.PACKAGES.BASE);
    return listFrom(data, "packageList").map(toPackage);
  },
  /** Records which bookings went into a container (the bookings' stuff status is set separately). */
  async createStuffing(containerId: string, bookingIds: string[]): Promise<Stuffing> {
    const { data } = await api.post(API_ENDPOINTS.STUFFINGS.BASE, { container: containerId, bookings: bookingIds });
    return toStuffing(itemFrom(data, "data"));
  },
};
