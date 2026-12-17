import { z } from "zod";
import type { Facility, Weather } from "../../../packages/shared/model";

const shape = z.object({
  current: z.object({ temperature_2m: z.number(), time: z.number() }),
});
export async function fetchWeather(
  facility: Facility,
  now: number,
  provider = process.env.WEATHER_PROVIDER ?? "open-meteo",
  request = fetch,
): Promise<Weather | undefined> {
  if (provider !== "open-meteo") return;
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(facility.latitude),
    longitude: String(facility.longitude),
    current: "temperature_2m",
    timezone: "GMT",
    timeformat: "unixtime",
  }).toString();
  try {
    const response = await request(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) return;
    const parsed = shape.safeParse(await response.json());
    if (!parsed.success) return;
    const { temperature_2m, time } = parsed.data.current;
    if (time * 1000 > now + 15 * 60_000) return;
    return {
      source: "Open-Meteo",
      fetchedAt: now,
      observedAt: time * 1000,
      temperature: temperature_2m,
    };
  } catch {
    return undefined;
  }
}
