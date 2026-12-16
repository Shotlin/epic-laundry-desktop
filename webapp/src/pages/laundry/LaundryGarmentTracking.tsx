import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Box,
  CheckCircle2,
  History,
  Loader2,
  MapPin,
  Printer,
  ScanLine,
  Search,
  Shirt,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { apiGet, apiPost, operatorErrorMessage } from "@/lib/api";
import { invalidateProductionViews } from "@/lib/productionQueries";
import { withTagFormatOverride } from "@/lib/tagFormats";
import {
  deliverPrintDocument,
  type PrintOrder,
  type PrintSettings,
  type PrintTag,
} from "@/lib/laundryPrint";
import VisualEmptyState from "@/components/laundry/VisualEmptyState";

type Unit = {
  id: string;
  code: string;
  tagCode: string;
  orderId: string;
  orderNumber: string;
  customer: { name: string; phone: string };
  garment: { name: string };
  service: { name: string };
  unit: string;
  sequence: number;
  state: string;
  location: string;
  condition: string;
  expectedDeliveryDate?: string;
  isOverdue?: boolean;
  eventCount: number;
  reprintCount: number;
};
type UnitDetail = Unit & {
  scanResult?: "accepted" | "already_at_stage";
  events: Array<{
    id: string;
    event: string;
    fromState?: string;
    toState?: string;
    location?: string;
    actor: string;
    note?: string;
    createdAt: string;
  }>;
  reprints: Array<{
    id: string;
    previousTagCode: string;
    newTagCode: string;
    station: string;
    reason: string;
    actor: string;
    createdAt: string;
  }>;
};
type ContainerDetail = {
  scanResult?: "accepted" | "already_at_stage";
  id: string;
  tagCode: string;
  tagPayload: string;
  orderId: string;
  orderNumber: string;
  customer: { id: string; name: string; phone: string };
  sequence: number;
  total: number;
  weightKg?: number;
  orderWeightKg?: number;
  state: string;
  location: string;
  condition: string;
  expectedDeliveryDate?: string;
  events: Array<{
    id: string;
    event: string;
    fromState?: string;
    toState?: string;
    location?: string;
    actor: string;
    note?: string;
    createdAt: string;
  }>;
};
type PrintableOrder = PrintOrder & { tags: PrintTag[] };
type RackOccupancy = {
  asOf: string;
  totals: {
    rackedUnits: number;
    locations: number;
    unassignedRackedUnits: number;
    occupiedSlots: number;
    configuredLocations?: number;
    configuredCapacity?: number;
    availableSlots?: number;
    overCapacityLocations?: number;
  };
  locations: Array<{
    location: string;
    occupied: number;
    capacity: number | null;
    available: number | null;
    utilizationPercent: number | null;
    overCapacity: boolean;
    units: Array<{
      id: string;
      tagCode: string;
      orderId: string;
      orderNumber: string;
      customer: string;
      garment: string;
      updatedAt: string;
    }>;
  }>;
};
const states = [
  "Intake",
  "Sorted",
  "Processing",
  "QC",
  "Rewash",
  "Assembly",
  "Racked",
  "Dispatched",
  "Delivered",
  "Missing",
  "Damaged",
  "Cancelled",
];

export default function LaundryGarmentTracking() {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [tagCode, setTagCode] = useState("");
  const [scanKind, setScanKind] = useState<"garment" | "container">("garment");
  const [nextState, setNextState] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<UnitDetail | null>(null);
  const [selectedContainer, setSelectedContainer] =
    useState<ContainerDetail | null>(null);
  const [notice, setNotice] = useState("");
  const [fastScan, setFastScan] = useState(true);
  const [scanFeedback, setScanFeedback] = useState<"idle" | "success" | "warning" | "error">("idle");
  const [searchParams] = useSearchParams();
  const units = useQuery({
    queryKey: ["garment-units", search, stateFilter],
    queryFn: () =>
      apiGet<Unit[]>(
        `/laundry/garment-units?search=${encodeURIComponent(search)}${stateFilter ? `&state=${encodeURIComponent(stateFilter)}` : ""}`,
      ),
  });
  const occupancy = useQuery({
    queryKey: ["rack-occupancy"],
    queryFn: () => apiGet<RackOccupancy>("/laundry/rack-occupancy"),
  });
  const scan = useMutation({
    mutationFn: (code: string = tagCode) =>
      apiPost<UnitDetail>("/laundry/garment-units/scan", {
        tagCode: code,
        nextState: nextState || undefined,
        location: location || undefined,
        note: note || undefined,
      }),
    onSuccess: async (data) => {
      setSelected(data);
      setTagCode(data.tagCode);
      setNextState("");
      setNotice("Scan recorded in the garment audit trail.");
      setScanFeedback(data.scanResult === "already_at_stage" ? "warning" : "success");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["garment-units"] }),
        client.invalidateQueries({ queryKey: ["rack-occupancy"] }),
        invalidateProductionViews(client),
      ]);
    },
    onError: () => setScanFeedback("error"),
  });
  const containerScan = useMutation({
    mutationFn: (code: string = tagCode) =>
      apiPost<ContainerDetail>("/laundry/containers/scan", {
        tagCode: code,
        nextState: nextState || undefined,
        location: location || undefined,
        note: note || undefined,
      }),
    onSuccess: (data) => {
      setSelectedContainer(data);
      setSelected(null);
      setTagCode(data.tagCode);
      setNextState("");
      setNotice("Scan recorded in the container audit trail.");
      setScanFeedback(data.scanResult === "already_at_stage" ? "warning" : "success");
    },
    onError: () => setScanFeedback("error"),
  });
  const inspect = useMutation({
    mutationFn: (id: string) =>
      apiGet<UnitDetail>(`/laundry/garment-units/${id}`),
    onSuccess: (data) => {
      setSelected(data);
      setTagCode(data.tagCode);
      setNotice("");
    },
  });
  const reprint = useMutation({
    mutationFn: async () => {
      const data = await apiPost<UnitDetail>(
        `/laundry/garment-units/${selected?.id}/reprint`,
        { station: "Counter", reason: note },
      );
      const print = await printTagForUnit(data.orderId, data.id, data.tagCode);
      if (!print.ok)
        throw new Error(
          "Same-tag reprint was recorded, but the print command could not be started. Use Print Centre to retry.",
        );
      return { data, print };
    },
    onSuccess: ({ data, print }) => {
      setSelected(data);
      setTagCode(data.tagCode);
      setNote("");
      setNotice(
        print.auditRecorded
          ? "Same tag printed again. Identity preserved and the reprint is in the audit trail."
          : "Same tag printed again, but print history could not be saved. Retry from Print Centre if needed.",
      );
    },
  });
  const replace = useMutation({
    mutationFn: async () => {
      const data = await apiPost<UnitDetail>(
        `/laundry/garment-units/${selected?.id}/replace-tag`,
        { station: "Counter", reason: note },
      );
      const print = await printTagForUnit(data.orderId, data.id, data.tagCode);
      if (!print.ok)
        throw new Error(
          "Tag replacement was recorded, but the new tag could not be printed. Use Print Centre to retry.",
        );
      return { data, print };
    },
    onSuccess: ({ data, print }) => {
      setSelected(data);
      setTagCode(data.tagCode);
      setNote("");
      setNotice(
        print.auditRecorded
          ? "Tag replaced and the new active tag was printed. The previous tag is retired and will be rejected if scanned."
          : "Tag replaced and printed, but print history could not be saved. Retry from Print Centre if needed.",
      );
    },
  });
  const error =
    scan.error ||
    containerScan.error ||
    reprint.error ||
    replace.error ||
    inspect.error;
  useEffect(() => {
    const tag = searchParams.get("tag");
    if (tag) {
      setTagCode(tag);
      setSearch(tag);
      const kind = searchParams.get("kind");
      setScanKind(kind === "container" || (!kind && /^ELB-/i.test(tag)) ? "container" : "garment");
      if (searchParams.get("scan") === "1") window.setTimeout(() => { if (kind === "container") containerScan.mutate(tag); else scan.mutate(tag); }, 0);
    }
  }, [searchParams]);
  const scanStates =
    scanKind === "container"
      ? [
          "Intake",
          "Processing",
          "Ready",
          "Dispatched",
          "Delivered",
          "Missing",
          "Damaged",
          "Cancelled",
        ]
      : states;
  const doScan = (code = tagCode) => {
    if (!code.trim()) return;
    setScanFeedback("idle");
    if (scanKind === "container") containerScan.mutate(code.trim());
    else scan.mutate(code.trim());
  };
  useEffect(() => {
    if (!fastScan) return;
    const onScan = (event: Event) => {
      const code = String((event as CustomEvent<{ code?: string }>).detail?.code || '').trim();
      if (!code) return;
      const normalized = code.toUpperCase();
      if (!normalized.startsWith('ELT-') && !normalized.startsWith('GU-') && !normalized.startsWith('ELB-')) return;
      event.preventDefault();
      const isContainer = normalized.startsWith('ELB-');
      if (isContainer && scanKind !== 'container') setScanKind('container');
      if (!isContainer && scanKind === 'container' && code.toUpperCase().startsWith('ELB-') === false) setScanKind('garment');
      if (isContainer) containerScan.mutate(code); else scan.mutate(code);
    };
    window.addEventListener('epic-global-scan', onScan);
    return () => window.removeEventListener('epic-global-scan', onScan);
  }, [fastScan, scanKind, nextState, location, note, scan, containerScan]);
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">Tags</h1>
          <p className="mt-1 max-w-2xl text-sm text-pos-copy">Scan a tag to see the garment or move it to the next step.</p>
        </div>
        <div className="rounded-xl border border-pos-line bg-pos-wash px-4 py-3 text-xs font-semibold text-pos-ink">
          <ScanLine className="mr-2 inline h-4 w-4" />
          No customer data is encoded in tags
        </div>
      </div>
      <section className="mt-6 rounded-xl border border-pos-line bg-pos-paper p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-pos-soft px-3 py-2.5"><div><p className="text-xs font-bold text-pos-ink">Fast-scan station</p><p className="text-xs text-pos-copy">Keyboard-wedge scanners can scan without focusing the code field.</p></div><label className="flex items-center gap-2 text-xs font-bold text-pos-ink"><input type="checkbox" checked={fastScan} onChange={(event) => setFastScan(event.target.checked)} className="h-4 w-4 accent-pos-brand" />Global listener {fastScan ? "on" : "off"}</label></div>
        <div className="mb-4 flex gap-1 rounded-xl bg-pos-soft p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setScanKind("garment");
              setTagCode("");
              setNextState("");
              setSelectedContainer(null);
            }}
            className={`flex-1 rounded-lg px-3 py-2 ${scanKind === "garment" ? "bg-pos-paper text-pos-ink shadow-sm" : "text-pos-copy"}`}
          >
            <Shirt className="mr-1.5 inline h-3.5 w-3.5" />
            Garment tag
          </button>
          <button
            type="button"
            onClick={() => {
              setScanKind("container");
              setTagCode("");
              setNextState("");
              setSelected(null);
            }}
            className={`flex-1 rounded-lg px-3 py-2 ${scanKind === "container" ? "bg-pos-paper text-pos-warn shadow-sm" : "text-pos-copy"}`}
          >
            <Box className="mr-1.5 inline h-3.5 w-3.5" />
            Bag / container tag
          </button>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_150px] xl:grid-cols-[minmax(0,1.5fr)_180px_180px_auto]">
          <label className="text-xs font-bold text-pos-copy">
            {scanKind === "container"
              ? "Container tag or code"
              : "Tag or unit code"}
            <input
              autoFocus
              value={tagCode}
              onChange={(e) => setTagCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && tagCode.trim()) doScan(tagCode);
              }}
              placeholder={
                scanKind === "container"
                  ? "ELB-20260830-000001"
                  : "GU-20260829-000001"
              }
              className="mt-1.5 h-11 w-full rounded-xl border border-pos-line bg-pos-paper px-3 text-sm font-semibold tracking-wide text-pos-ink"
            />
          </label>
          <label className="text-xs font-bold text-pos-copy">
            Move to
            <select
              value={nextState}
              onChange={(e) => setNextState(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-pos-line bg-pos-paper px-3 text-sm font-medium"
            >
              <option value="">Inspect only</option>
              {scanStates.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-bold text-pos-copy">
            Location
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Steam station"
              className="mt-1.5 h-11 w-full rounded-xl border border-pos-line bg-pos-paper px-3 text-sm font-medium"
            />
          </label>
          <button
            disabled={
              !tagCode.trim() || scan.isPending || containerScan.isPending
            }
            onClick={() => doScan()}
            className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-pos-brand px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {scan.isPending || containerScan.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ScanLine className="h-4 w-4" />
            )}
            Scan tag
          </button>
        </div>
        <label className="mt-3 block max-w-2xl text-xs font-semibold text-pos-copy">
          Operator note
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional handoff note or exception detail"
            className="mt-1.5 h-10 w-full rounded-xl border border-pos-line bg-pos-paper px-3 text-sm font-normal"
          />
        </label>
          {notice ? (
          <p className="mt-3 text-sm font-semibold text-pos-ink">
            <CheckCircle2 className="mr-1.5 inline h-4 w-4" />
            {notice}
          </p>
          ) : null}
          {scanFeedback !== "idle" ? <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-xs font-bold ${scanFeedback === "success" ? "bg-pos-wash text-pos-ink" : scanFeedback === "warning" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700"}`}>{scanFeedback === "success" ? "Green · scan accepted and recorded" : scanFeedback === "warning" ? "Amber · already at this stage; duplicate scan recorded" : "Red · scan rejected; no state change was recorded"}</p> : null}
        {error ? (
          <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
            {operatorErrorMessage(error, "The tracking action could not be saved.")}
          </p>
        ) : null}
      </section>
      {selected ? (
        <Detail
          unit={selected}
          note={note}
          pending={reprint.isPending || replace.isPending}
          onReprint={() => reprint.mutate()}
          onReplace={() => replace.mutate()}
        />
      ) : null}
      {selectedContainer ? (
        <ContainerDetailPanel container={selectedContainer} />
      ) : null}
      {occupancy.data ? <RackOccupancyPanel data={occupancy.data} /> : null}
      {occupancy.data ? <RackCapacitySummary data={occupancy.data} /> : null}
      <section className="mt-6 overflow-hidden rounded-xl border border-pos-line bg-pos-paper">
        <header className="flex flex-col gap-3 border-b border-pos-line bg-pos-paper p-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">
              Active garment units
            </h2>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-pos-copy" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tag, order, unit"
                className="h-10 w-full rounded-xl border border-pos-line bg-pos-paper pl-9 pr-3 text-sm sm:w-64"
              />
            </label>
            <label className="relative block">
              <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-pos-copy" />
              <select
                aria-label="Filter garment state"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="h-10 w-full rounded-xl border border-pos-line bg-pos-paper pl-9 pr-8 text-sm sm:w-40"
              >
                <option value="">All states</option>
                {states.map((state) => (
                  <option key={state} value={state}>
                    {state}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>
        {units.isLoading ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-pos-link" />
          </div>
        ) : units.data?.length ? (
          <div className="divide-y divide-pos-line">
            {units.data.map((unit) => (
              <button
                type="button"
                key={unit.id}
                onClick={() => inspect.mutate(unit.id)}
                className="flex w-full flex-col gap-3 p-5 text-left transition hover:bg-pos-paper sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pos-wash text-pos-link">
                    <Shirt className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="font-bold text-pos-ink">{unit.tagCode}</p>
                    <p className="mt-0.5 text-sm font-medium text-pos-ink">
                      {unit.garment.name} · {unit.service.name}{" "}
                      <span className="font-normal text-pos-copy">
                        · {unit.customer.name}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-pos-copy">
                      <MapPin className="mr-1 inline h-3 w-3" />
                      {unit.orderNumber} · {unit.location} · {unit.eventCount}{" "}
                      events
                      {unit.reprintCount
                        ? ` · ${unit.reprintCount} reprint${unit.reprintCount === 1 ? "" : "s"}`
                        : ""}
                      {unit.expectedDeliveryDate
                        ? ` · due ${unit.expectedDeliveryDate}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={`w-fit rounded-full px-3 py-1 text-xs font-bold ${unit.state === "Delivered" ? "bg-pos-wash text-pos-ink" : unit.state === "Damaged" || unit.state === "Missing" ? "bg-rose-50 text-rose-700" : "bg-pos-warnwash text-pos-warn"}`}
                  >
                    {unit.state}
                  </span>
                  {unit.isOverdue ? (
                    <span className="text-xs font-bold text-rose-700">
                      SLA overdue
                    </span>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <VisualEmptyState
            kind="operations"
            compact
            title={search || stateFilter ? "No garment units match" : "No garment units yet"}
            detail={search || stateFilter ? "Try another tag, order, unit or state filter." : "Garment units will appear here after the first intake is tagged."}
          />
        )}
      </section>
    </div>
  );
}

async function printTagForUnit(
  orderId: string,
  unitId: string,
  tagCode: string,
): Promise<{ ok: boolean; auditRecorded: boolean }> {
  const [order, settings] = await Promise.all([
    apiGet<PrintableOrder>(`/laundry/orders/${encodeURIComponent(orderId)}`),
    apiGet<PrintSettings>("/laundry/print-settings").catch(
      () => ({}) as PrintSettings,
    ),
  ]);
  const tag = order.tags.find(
    (candidate) =>
      candidate.unitId === unitId || candidate.tagNumber === tagCode,
  );
  if (!tag)
    throw new Error(
      "The active tag is not available in the selected order print set.",
    );
  const outcome = await deliverPrintDocument(
    "tags",
    order,
    withTagFormatOverride(settings),
    [tag],
    { filename: `${order.orderNumber}-${tag.tagNumber}` },
  ).catch(() => ({ ok: false, evidence: "The tag could not be prepared" }));
  const ok = outcome.ok;
  let auditRecorded = false;
  try {
    await apiPost("/laundry/print-jobs", {
      orderId,
      templateId: "recommended-a4-6",
      templateVersion: "1",
      printerProfile: settings.printerProfile || "system-default",
      tagIds: [unitId],
      documentType: "garment-tags",
      requestedCopies: 1,
      status: ok ? "Printed" : "Cancelled",
      evidence: ok
        ? "Native print command accepted; physical output not independently verified"
        : "Operator cancelled or print command failed",
    });
    auditRecorded = true;
  } catch {
    /* the tag lifecycle command is already durable; the caller reports the missing audit record */
  }
  return { ok, auditRecorded };
}

function ContainerDetailPanel({ container }: { container: ContainerDetail }) {
  return (
    <section className="mt-5 grid gap-5 xl:grid-cols-[1.1fr_1fr]">
      <article className="rounded-xl border border-pos-field bg-pos-warnwash p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">
              {container.tagCode}
            </h2>
            <p className="mt-1 text-sm text-pos-warn">
              {container.orderNumber} · {container.customer.name}
            </p>
          </div>
          <span className="rounded-full bg-pos-brand px-3 py-1 text-xs font-bold text-pos-ink">
            {container.state}
          </span>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 text-sm text-pos-copy">
          <MetricDark
            label="Sequence"
            value={`${container.sequence} / ${container.total}`}
          />
          <MetricDark
            label="Order total weight"
            value={container.orderWeightKg === undefined ? "Not recorded" : `${container.orderWeightKg} kg`}
          />
          <MetricDark
            label="Individual bag weight"
            value={container.weightKg === undefined ? "Not recorded" : `${container.weightKg} kg`}
          />
          <MetricDark label="Location" value={container.location} />
          <MetricDark label="Condition" value={container.condition} />
        </div>
        <p className="mt-6 text-xs text-pos-copy">
          Container identity is separate from garment-piece tags. Scan it at
          bulk intake, processing, ready, dispatch, and delivery handoffs.
        </p>
      </article>
      <article className="rounded-xl border border-pos-line bg-pos-paper p-6">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-pos-link" />
          <h2 className="text-lg text-pos-ink font-figure font-bold">
            Container audit trail
          </h2>
        </div>
        <div className="mt-5 max-h-64 space-y-4 overflow-auto pr-2">
          {container.events
            .slice()
            .reverse()
            .map((event) => (
              <div
                key={event.id}
                className="relative border-l-2 border-pos-field pl-4"
              >
                <p className="text-sm font-bold text-pos-warn">
                  {event.event === "state_transition"
                    ? `${event.fromState} → ${event.toState}`
                    : event.event.replace(/_/g, " ")}
                </p>
                <p className="mt-0.5 text-xs text-pos-copy">
                  {event.location || "—"} · {event.actor} ·{" "}
                  {new Date(event.createdAt).toLocaleString("en-IN")}
                </p>
                {event.note ? (
                  <p className="mt-1 text-xs text-pos-copy">{event.note}</p>
                ) : null}
              </div>
            ))}
        </div>
      </article>
    </section>
  );
}
function MetricDark({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-bold text-pos-warn">
        {label}
      </p>
      <p className="mt-1 truncate font-semibold text-pos-copy">{value}</p>
    </div>
  );
}

function Detail({
  unit,
  note,
  pending,
  onReprint,
  onReplace,
}: {
  unit: UnitDetail;
  note: string;
  pending: boolean;
  onReprint: () => void;
  onReplace: () => void;
}) {
  return (
    <section className="mt-5 grid gap-5 xl:grid-cols-[1.1fr_1fr]">
      {" "}
      <article className="rounded-xl border border-pos-line bg-[#17151f] p-6 text-[#eaf0e9]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="mt-1 text-lg font-figure font-bold">{unit.tagCode}</h2>
            <p className="mt-1 text-sm text-[#bfd0c9]">
              {unit.garment.name} · {unit.service.name} · {unit.customer.name}
            </p>
          </div>
          <span className="rounded-full bg-pos-brand px-3 py-1 text-xs font-bold text-pos-ink">
            {unit.state}
          </span>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
          <Metric label="Order" value={unit.orderNumber} />
          <Metric label="Last scanned location" value={unit.location} />
          <Metric label="Condition" value={unit.condition} />
          <Metric label="Events" value={String(unit.events.length)} />
        </div>
        {isStageAheadOfScan(unit.state, unit.location) ? <p role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Stage and location disagree: this garment is marked {unit.state} but its last scanned location is {unit.location}. The stage was advanced with the order (operator override), not by scanning. Ask a supervisor to confirm where it physically is before handing it over.</p> : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            disabled={pending || note.trim().length < 3}
            onClick={onReprint}
            className="inline-flex items-center gap-2 rounded-xl bg-pos-paper px-4 py-2.5 text-sm font-bold text-pos-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            {pending ? "Working…" : "Print again"}
          </button>
          <button
            disabled={pending || note.trim().length < 3}
            onClick={onReplace}
            className="inline-flex items-center gap-2 rounded-xl border border-pos-field px-4 py-2.5 text-sm font-bold text-[#f3d48e] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            Replace tag
          </button>
        </div>
        <p className="mt-2 text-xs text-pos-copy">
          Print again preserves this tag. Replace retires it and creates a new
          active tag. Both require a reason.
        </p>
        {note.trim().length < 3 ? <p className="mt-1 text-xs font-semibold text-[#f3d48e]">These buttons are off until you type a reason (at least 3 letters) in the note box. After replacing a tag, physically relabel the garment.</p> : null}
      </article>
      <article className="rounded-xl border border-pos-line bg-pos-paper p-6">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-pos-link" />
          <h2 className="text-lg text-pos-ink font-figure font-bold">Audit trail</h2>
        </div>
        <div className="mt-5 max-h-64 space-y-4 overflow-auto pr-2">
          {unit.events
            .slice()
            .reverse()
            .map((event) => (
              <div
                key={event.id}
                className="relative border-l-2 border-pos-line pl-4"
              >
                <p className="text-sm font-bold text-pos-ink">
                  {event.event === "state_transition"
                    ? `${event.fromState} → ${event.toState}`
                    : event.event.replace(/_/g, " ")}
                </p>
                <p className="mt-0.5 text-xs text-pos-copy">
                  {event.location || "—"} · {event.actor} ·{" "}
                  {new Date(event.createdAt).toLocaleString("en-IN")}
                </p>
                {event.note ? (
                  <p className="mt-1 text-xs text-pos-copy">{event.note}</p>
                ) : null}
              </div>
            ))}
        </div>
        {unit.reprints.length ? (
          <div className="mt-5 rounded-xl bg-pos-warnwash p-3 text-xs text-pos-warn">
            <AlertTriangle className="mr-1 inline h-4 w-4" />
            {unit.reprints.length} tag print/replacement event
            {unit.reprints.length === 1 ? "" : "s"} recorded.
          </div>
        ) : null}
      </article>
    </section>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-bold text-pos-copy">
        {label}
      </p>
      <p className="mt-1 truncate font-semibold">{value}</p>
    </div>
  );
}

function RackOccupancyPanel({ data }: { data: RackOccupancy }) {
  return (
    <section className="mt-6 rounded-xl border border-pos-line bg-pos-paper p-5">
      <div className="flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-pos-link" />
        <div>
          <h2 className="text-lg text-pos-ink font-figure font-bold">
            Rack & bin occupancy
          </h2>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard
          label="Racked units"
          value={String(data.totals.rackedUnits)}
        />
        <MetricCard
          label="Occupied locations"
          value={String(data.totals.locations)}
        />
        <MetricCard
          label="Occupied slots"
          value={String(data.totals.occupiedSlots)}
        />
        <MetricCard
          label="Unassigned"
          value={String(data.totals.unassignedRackedUnits)}
        />
      </div>
      {data.locations.length ? (
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.locations.map((location) => (
            <article
              key={location.location}
              className="rounded-xl border border-pos-line bg-pos-paper p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold text-pos-ink">
                  {location.location}
                </p>
                <span className="rounded-full bg-pos-wash px-2 py-1 text-xs font-bold text-pos-ink">
                  {location.occupied} unit{location.occupied === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-2 space-y-1">
                {location.units.slice(0, 5).map((unit) => (
                  <p
                    key={unit.id}
                    className="truncate text-xs text-pos-copy"
                  >
                    <span className="font-mono font-semibold text-pos-ink">
                      {unit.tagCode}
                    </span>{" "}
                    · {unit.garment} · {unit.orderNumber}
                  </p>
                ))}
                {location.occupied > location.units.length ? (
                  <p className="text-xs text-pos-copy">
                    +{location.occupied - location.units.length} more units
                  </p>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <VisualEmptyState
          kind="operations"
          compact
          title="Rack is clear"
          detail="Racked garments will appear here with their physical location and retrieval trail."
        />
      )}
      <p className="mt-4 text-xs text-pos-copy">
        Occupancy is derived from durable Racked units; capacity is not claimed
        until a physical rack profile is configured.
      </p>
    </section>
  );
}

function RackCapacitySummary({ data }: { data: RackOccupancy }) {
  if (!data.totals.configuredLocations) return null;
  return (
    <section className="mt-4 rounded-xl border border-pos-line bg-pos-wash p-4">
      <p className="text-xs font-bold text-pos-link">
        Capacity control
      </p>
      <p className="mt-1 text-sm font-semibold text-pos-ink">
        {data.totals.availableSlots ?? 0} slots available across{" "}
        {data.totals.configuredLocations} configured location
        {data.totals.configuredLocations === 1 ? "" : "s"}.
      </p>
      {data.totals.overCapacityLocations ? (
        <p className="mt-1 text-xs font-bold text-rose-700">
          {data.totals.overCapacityLocations} location
          {data.totals.overCapacityLocations === 1 ? "" : "s"} exceed configured
          capacity. Resolve before assigning more garments.
        </p>
      ) : (
        <p className="mt-1 text-xs text-pos-copy">
          All configured locations are within their owner-defined physical
          limits.
        </p>
      )}
    </section>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-pos-line bg-pos-paper p-3">
      <p className="text-xs font-bold text-pos-copy">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold text-pos-ink">{value}</p>
    </div>
  );
}

const AHEAD_OF_INTAKE = ['sorted', 'processing', 'qc', 'quality check', 'rewash', 'assembly', 'racked', 'dispatched', 'delivered']
function isStageAheadOfScan(state: string, location: string) {
  return /intake/i.test(location || '') && AHEAD_OF_INTAKE.includes(String(state || '').toLowerCase())
}
