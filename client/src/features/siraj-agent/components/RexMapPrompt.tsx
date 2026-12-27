import { useState } from "react";
import { Button } from "@/components/ui/button";
import { LocationPicker } from "@/components/LocationPicker";
import { CITY_COORDINATES } from "@/components/MosqueFormFields";
import type { RexReply } from "../../../../../server/modules/siraj-agent/siraj-agent.contract";
import { readMosqueMapPoint } from "../../../../../shared/mosqueRegistration";

export function RexMapPrompt({ map, busy, onSelect }: {
  map: NonNullable<RexReply["map"]>;
  busy: boolean;
  onSelect: (location: string) => void;
}) {
  const [point, setPoint] = useState(() => readMosqueMapPoint(map.point));
  return <div className="space-y-2">
    <LocationPicker selectionOnly center={CITY_COORDINATES[map.city ?? ""]} value={point}
      className={busy ? "pointer-events-none" : undefined} onChange={setPoint} />
    <Button type="button" className="siraj-primary" disabled={!point || busy}
      onClick={() => { if (point) onSelect(`${point.lat},${point.lng}`); }}>اعتماد الموقع</Button>
  </div>;
}
