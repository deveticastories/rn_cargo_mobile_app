import { useEffect, useMemo } from "react";
import { isObjectId, nameOf } from "@/services/mappers";
import { ensureMaster } from "@/store/ensure";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import type { PlaceParts } from "@/components/Place";
import type { Booking } from "@/types";

export interface CustomerInfo {
  name: string;
  location: string;
  country: string;
  whatsapp: string;
  alternativeNo: string;
}

/**
 * A country's display name: a country id is turned into its name from the countries API;
 * an id that isn't found shows nothing (never the raw id); a plain name is kept as it is.
 */
export function countryNameFrom(countries: { _id: string; name?: unknown }[], value: unknown): string {
  const v = nameOf(value).trim();
  if (!v) return "";
  const byId = countries.find((c) => c._id === v);
  if (byId) return String(byId.name ?? "").trim();
  return isObjectId(v) ? "" : v;
}

/**
 * Bookings carry populated sender/receiver refs, but older backend builds may
 * populate only `name`; fall back to the Customers master for place and phone.
 * Receiver countries may come as ids, so they're named from the countries API.
 */
export function useCustomerLookup() {
  const dispatch = useAppDispatch();
  const customers = useAppSelector((s) => s.masters.customers.items);
  const countries = useAppSelector((s) => s.masters.countries.items);
  useEffect(() => {
    dispatch(ensureMaster("countries"));
  }, [dispatch]);

  return useMemo(() => {
    const countryName = (value: unknown) => countryNameFrom(countries, value);
    const map = new Map<string, CustomerInfo>();
    for (const c of customers) {
      map.set(c._id, {
        name: String(c.name ?? ""),
        location: String(c.location ?? ""),
        country: countryName(c.country),
        whatsapp: String(c.whatsapp ?? ""),
        alternativeNo: String(c.alternativeNo ?? ""),
      });
    }
    const senderPlace = (b: Booking) => b.sender.location || map.get(b.sender.id)?.location || "";
    const receiverCountry = (b: Booking) => countryName(b.receiver.country) || map.get(b.receiver.id)?.country || "";
    const receiverLocation = (b: Booking) => b.receiver.location || map.get(b.receiver.id)?.location || "";
    const receiverPlace = (b: Booking) => [receiverLocation(b), receiverCountry(b)].filter(Boolean).join(", ");
    const receiverCity = (b: Booking) => receiverLocation(b) || receiverCountry(b);
    // The same places split into location / country, for colouring them.
    const senderParts = (b: Booking): PlaceParts => ({ location: senderPlace(b) });
    const receiverParts = (b: Booking): PlaceParts => ({ location: receiverLocation(b), country: receiverCountry(b) });
    const receiverCityParts = (b: Booking): PlaceParts => {
      const location = receiverLocation(b);
      return location ? { location } : { country: receiverCountry(b) };
    };
    return { map, countryName, senderPlace, receiverPlace, receiverCity, receiverCountry, senderParts, receiverParts, receiverCityParts };
  }, [customers, countries]);
}
