import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Download,
  History,
  Loader2,
  Printer,
  Search,
  Tag,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { apiGet, apiPost } from "@/lib/api";
import type { LaundryOrder } from "@/lib/laundry";
import {
  deliverPrintDocument,
  type PrintOrder,
  type PrintSettings,
  type PrintTag,
} from "@/lib/laundryPrint";
import { formatINR, formatMoney } from "@/lib/utils";
import { summaryRows } from "@/lib/priceBreakdown";
import VisualEmptyState from "@/components/laundry/VisualEmptyState";
import { TagFormatBar, TagLabelPreview } from "@/components/laundry/TagFormatBar";
import { LabelPrinterPanel } from "@/components/laundry/LabelPrinterPanel";
import {
  applyTagFormatOverride,
  readTagFormatOverride,
  resolveTagFormat,
  writeTagFormatOverride,
  type TagFormatOverride,
} from "@/lib/tagFormats";

type Detail = LaundryOrder &
  PrintOrder & {
    receipt: PrintOrder["receipt"];
    tags: PrintTag[];
    containerTags?: PrintTag[];
  };
type PrintJob = {
  id: string;
  orderId: string;
  documentType: string;
  requestedCopies: number;
  requestedBy: string;
  createdAt: string;
  status: string;
  templateId: string;
  evidence?: string;
  tagIds: string[];
};
type Tab = "invoice" | "mini-invoice" | "garment-tags" | "bag-tags" | "history";
type PrintQueueFilter = "today" | "ready" | "unprinted" | "partial" | "reprints" | "completed" | "all";

export default function LaundryPrintCentre() {
  const [search, setSearch] = useState("");
  const [orderFilter, setOrderFilter] = useState<PrintQueueFilter>("today");
  const [selected, setSelected] = useState("");
  const [tab, setTab] = useState<Tab>("garment-tags");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [worksetOpen, setWorksetOpen] = useState(false);
  const [searchParams] = useSearchParams();
  useEffect(() => {
    const order = searchParams.get("order");
    if (order) {
      setSelected(order);
      setWorksetOpen(true);
    }
  }, [searchParams]);
  const orders = useQuery({
    queryKey: ["print-centre-orders", search],
    queryFn: () =>
      apiGet<LaundryOrder[]>(
        `/laundry/orders?search=${encodeURIComponent(search)}`,
      ),
  });
  const detail = useQuery({
    queryKey: ["print-centre-order", selected],
    queryFn: () => apiGet<Detail>(`/laundry/orders/${selected}`),
    enabled: Boolean(selected),
  });
  const settings = useQuery({
    queryKey: ["print-centre-settings"],
    queryFn: () => apiGet<PrintSettings>("/laundry/print-settings"),
  });
  // Label size / printer resolution belong to the printer on this computer: remembered here and applied
  // over the saved template, so every tag print on this machine agrees.
  const [formatOverride, setFormatOverride] = useState<TagFormatOverride | null>(readTagFormatOverride);
  const printSettings = useMemo<PrintSettings>(
    () => ({
      ...(settings.data || {}),
      tagTemplate: applyTagFormatOverride(settings.data?.tagTemplate, formatOverride),
    }),
    [settings.data, formatOverride],
  );
  function changeFormat(next: TagFormatOverride) {
    setFormatOverride(next);
    writeTagFormatOverride(next);
  }
  const jobs = useQuery({
    queryKey: ["print-centre-history", selected],
    queryFn: () =>
      apiGet<PrintJob[]>(
        `/laundry/print-jobs${selected ? `?orderId=${encodeURIComponent(selected)}` : ""}`,
      ),
  });
  const allJobs = useQuery({
    queryKey: ["print-centre-history-all"],
    queryFn: () => apiGet<PrintJob[]>("/laundry/print-jobs"),
  });
  const order = detail.data;
  const tags = order?.tags || [];
  const containerTags = order?.containerTags || [];
  const activeTags = tab === "bag-tags" ? containerTags : tags;
  const selectedRows = useMemo(
    () =>
      activeTags.filter((tag) =>
        selectedTags.includes(tag.containerId || tag.unitId || tag.tagNumber),
      ),
    [selectedTags, activeTags],
  );
  const allSelected =
    activeTags.length > 0 && selectedRows.length === activeTags.length;

  async function runDocument(kind: "print" | "pdf", scope: "all" | "selected" | "auto" = "auto") {
    if (!order) return;
    const receiptTab = tab === "invoice" || tab === "mini-invoice";
    const rows = receiptTab
      ? []
      : scope === "all"
        ? activeTags
        : scope === "selected"
          ? selectedRows
          : selectedRows.length
            ? selectedRows
            : activeTags;
    const containerTab = tab === "bag-tags";
    const documentKind = receiptTab ? "receipt" : "tags";
    const template = printSettings.tagTemplate;
    let outcome: { ok: boolean; evidence: string };
    try {
      // Tags go out in the order shown, first to last, as one batch — no per-tag re-selection.
      outcome = await deliverPrintDocument(documentKind, order, printSettings, rows, {
        pdf: kind === "pdf",
        filename: `${order.orderNumber}-${tab}`,
      });
    } catch (cause) {
      setNotice(cause instanceof Error ? `Could not prepare the ${kind === "pdf" ? "PDF" : "print"}: ${cause.message}` : "Could not prepare the document.");
      return;
    }
    const ok = outcome.ok;
    const count = rows.length;
    const noun = containerTab ? "bag tag" : "garment tag";
    const sheet = template?.pageSize === "thermal" || template?.preset?.startsWith("mini") || template?.preset?.startsWith("thermal");
    setNotice(
      !ok
        ? "Print was cancelled or could not be started."
        : receiptTab
          ? kind === "pdf"
            ? "Invoice document prepared."
            : "Print dialog opened for the invoice."
          : kind === "pdf"
            ? `PDF downloaded — ${count} ${noun}${count === 1 ? "" : "s"}, Code 128 barcodes, ${sheet ? "one label per page" : "A4 sheet layout"}.`
            : `${count} ${noun}${count === 1 ? "" : "s"} sent to the print dialog — ${sheet ? "each on its own label, in order" : "on A4 sheets"}. Physical output is not independently verified.`,
    );
    try {
      await apiPost("/laundry/print-jobs", {
        orderId: order.id,
        templateId: template?.preset || "recommended-a4-6",
        templateVersion: "1",
        printerProfile: settings.data?.printerProfile || "system-default",
        ...(containerTab
          ? {
              containerIds: rows.map((row) => row.containerId || row.tagNumber),
            }
          : { tagIds: rows.map((row) => row.unitId || row.tagNumber) }),
        documentType: tab,
        requestedCopies: 1,
        status: ok ? (kind === "pdf" ? "Downloaded" : "Printed") : "Cancelled",
        evidence: ok ? outcome.evidence : "Operator cancelled or print command failed",
      });
      jobs.refetch();
      allJobs.refetch();
    } catch {
      setNotice(
        "The document action completed, but its audit record could not be saved.",
      );
    }
  }

  const visibleOrders = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const history = allJobs.data || [];
    const physicalJobs = (orderId: string) => history.filter((job) => job.orderId === orderId && ["garment-tags", "bag-tags"].includes(job.documentType) && ["Printed", "Downloaded"].includes(job.status));
    return (orders.data || []).filter(
      (row) => {
        const total = (row.physicalUnits?.length || 0) + (row.containers?.length || 0);
        const rowJobs = physicalJobs(row.id);
        const printedIds = new Set(rowJobs.flatMap((job) => job.tagIds || []));
        const printed = printedIds.size;
        if (orderFilter === "all") return true;
        if (orderFilter === "today") return row.orderDate === today;
        if (orderFilter === "ready") return ["Ready", "In Process", "Processing", "Racked"].includes(row.state);
        if (orderFilter === "unprinted") return total > 0 && printed === 0;
        if (orderFilter === "partial") return total > 0 && printed > 0 && printed < total;
        if (orderFilter === "reprints") return rowJobs.length > 1 || printedIds.size < rowJobs.reduce((sum, job) => sum + (job.tagIds || []).length, 0);
        return orderFilter === "completed" && row.state === "Delivered";
      },
    );
  }, [orders.data, allJobs.data, orderFilter]);
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
      <PageHeading />
      <div className="mt-6 min-h-[calc(100vh-220px)]">
        <OrderList
          search={search}
          setSearch={setSearch}
          filter={orderFilter}
          setFilter={setOrderFilter}
          orders={visibleOrders}
          loading={orders.isLoading}
          selected={selected}
          onSelect={(id) => {
            setSelected(id);
            setSelectedTags([]);
            setTab("garment-tags");
            setNotice("");
            setWorksetOpen(true);
          }}
        />
      </div>
      {worksetOpen ? (
        <PrintWorksetDrawer onClose={() => setWorksetOpen(false)}>
          {!selected ? <EmptyState /> : detail.isLoading || !order ? (
            <div className="grid min-h-[560px] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-pos-link" /></div>
          ) : <DocumentWorkspace
            order={order}
            tags={tags}
            containerTags={containerTags}
            tab={tab}
            setTab={(next) => {
              setTab(next);
              setSelectedTags([]);
            }}
            notice={notice}
            setNotice={setNotice}
            jobs={jobs.data || []}
            settings={printSettings}
            formatOverride={formatOverride}
            onFormatChange={changeFormat}
            selectedTags={selectedTags}
            selectedRows={selectedRows}
            allSelected={allSelected}
            setSelectedTags={setSelectedTags}
            onClose={() => setWorksetOpen(false)}
            onPrint={(scope) => void runDocument("print", scope)}
            onPdf={() => void runDocument("pdf")}
          />}
        </PrintWorksetDrawer>
      ) : null}
    </div>
  );
}

function PageHeading() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="font-figure text-[24px] font-extrabold leading-tight tracking-tight">Print bills and tags</h1>
        <p className="text-[13px] text-pos-copy">Find an order, then print its tags or bill.</p>
      </div>
      <div className="inline-flex h-9 items-center gap-2 rounded-lg border border-pos-line px-3 text-[13px] font-semibold text-pos-ink">
        <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-md" style={{ background: "color-mix(in srgb, #0a7fd1 14%, transparent)", color: "#0a7fd1" }}><Tag className="h-3.5 w-3.5" /></span>
        Barcode tags for label printers
      </div>
    </div>
  );
}
function EmptyState() {
  return (
    <div className="grid min-h-[560px] place-items-center">
      <VisualEmptyState
        kind="operations"
        title="Choose an order to begin"
        detail="Search by order, invoice, customer, phone, or active tag to prepare a document or tag batch."
      />
    </div>
  );
}
function OrderList({
  search,
  setSearch,
  filter,
  setFilter,
  orders,
  loading,
  selected,
  onSelect,
}: {
  search: string;
  setSearch: (value: string) => void;
  filter: PrintQueueFilter;
  setFilter: (value: PrintQueueFilter) => void;
  orders: LaundryOrder[];
  loading: boolean;
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="flex min-h-[calc(100vh-220px)] flex-col overflow-hidden rounded-[10px] border border-pos-line bg-pos-paper">
      <header className="border-b border-pos-line bg-pos-paper px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base text-pos-ink font-figure font-bold">Choose an order</h2>
            <p className="text-[13px] text-pos-copy">Its bill, tags and print history open on the right.</p>
          </div>
          <span className="rounded-md bg-pos-soft px-2.5 py-1 text-xs font-bold text-pos-copy">{orders.length} order{orders.length === 1 ? "" : "s"}</span>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-copy" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order, invoice, customer, phone or active tag"
              className="h-11 w-full rounded-[10px] border border-pos-line bg-pos-paper pl-9 pr-3 text-[15px] outline-none focus:border-pos-brand"
            />
          </div>
          <div className="flex flex-wrap gap-0.5 rounded-[10px] bg-pos-soft p-1 text-[13px] font-semibold text-pos-copy">
            {(["today", "ready", "unprinted", "partial", "reprints", "completed", "all"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`h-8 rounded-lg px-3 ${filter === value ? "bg-pos-paper text-pos-link shadow-sm" : "hover:text-pos-ink"}`}
              >
                {value === "today" ? "Today" : value === "ready" ? "Ready" : value === "unprinted" ? "Unprinted" : value === "partial" ? "Partial" : value === "reprints" ? "Reprints" : value === "completed" ? "Completed" : "All"}
              </button>
            ))}
          </div>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-pos-paper p-3 md:p-5">
        {loading ? (
          <Loader2 className="mx-auto my-16 h-5 w-5 animate-spin text-pos-link" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {orders.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelect(row.id)}
              className={`group w-full rounded-[10px] border p-4 text-left transition ${selected === row.id ? "border-pos-brand bg-pos-wash ring-1 ring-inset ring-pos-brand" : "border-pos-line bg-pos-paper hover:border-pos-line"}`}
            >
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0"><span className="block truncate text-sm font-bold text-pos-ink">
                  {row.invoiceNumber || row.orderNumber}
                </span><span className="mt-1 block truncate text-xs text-pos-copy">{row.orderNumber}</span></span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-pos-ink">
                  {formatINR(row.grandTotal)}
                </span>
              </span>
              <span className="mt-4 flex items-end justify-between gap-3 border-t border-pos-line pt-3"><span className="min-w-0"><span className="block truncate font-semibold text-pos-ink">{row.customer.name}</span><span className="mt-1 block text-xs font-bold text-pos-copy">Due {row.expectedDeliveryDate}</span></span><span className="rounded-full bg-pos-wash px-2.5 py-1 text-xs font-bold text-pos-link">{row.state}</span></span>
            </button>
          ))}</div>
        )}
        {!loading && !orders.length ? (
          <VisualEmptyState
            kind="orders"
            compact
            title="No orders in this queue"
            detail="Try All, change the date filter, or search another order."
          />
        ) : null}
      </div>
    </section>
  );
}

function PrintWorksetDrawer({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const drawerRef = useRef<HTMLElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const closeHandler = useRef(onClose);
  closeHandler.current = onClose;
  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => drawerRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeHandler.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (priorFocusRef.current?.isConnected) {
        priorFocusRef.current.focus();
        window.requestAnimationFrame(() => {
          if (priorFocusRef.current?.isConnected) priorFocusRef.current.focus();
        });
      }
    };
  }, []);
  const onTrapKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []).filter((element) => !element.hasAttribute("hidden"));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!drawerRef.current?.contains(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  return <>
    <button type="button" aria-label="Close live workset" onClick={onClose} className="fixed inset-0 z-40 cursor-default bg-pos-brand" />
    <aside ref={drawerRef} onKeyDown={onTrapKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Live print workset" className="fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-y-auto border-l border-pos-line bg-pos-paper px-4 py-5 animate-in slide-in-from-right duration-300 sm:w-[min(72vw,1040px)] sm:min-w-[680px] sm:px-6">
      {children}
    </aside>
  </>;
}

function DocumentWorkspace({
  order,
  tags,
  containerTags,
  tab,
  setTab,
  notice,
  setNotice,
  jobs,
  settings,
  formatOverride,
  onFormatChange,
  selectedTags,
  selectedRows,
  allSelected,
  setSelectedTags,
  onClose,
  onPrint,
  onPdf,
}: {
  order: Detail;
  tags: PrintTag[];
  containerTags: PrintTag[];
  tab: Tab;
  setTab: (tab: Tab) => void;
  notice: string;
  setNotice: (value: string) => void;
  jobs: PrintJob[];
  settings?: PrintSettings;
  formatOverride: TagFormatOverride | null;
  onFormatChange: (next: TagFormatOverride) => void;
  selectedTags: string[];
  selectedRows: PrintTag[];
  allSelected: boolean;
  setSelectedTags: (value: string[]) => void;
  onClose: () => void;
  onPrint: (scope: "all" | "selected") => void;
  onPdf: () => void;
}) {
  const tabs: Array<[Tab, string]> = [
    ["invoice", "Invoice"],
    ["mini-invoice", "Mini invoice"],
    ["garment-tags", `Garment tags (${tags.length})`],
    ["bag-tags", `Bag tags (${containerTags.length})`],
    ["history", "Print history"],
  ];
  const physicalTags = tab === "bag-tags" ? containerTags : tags;
  const canPrint =
    tab === "invoice" ||
    tab === "mini-invoice" ||
    ((tab === "garment-tags" || tab === "bag-tags") && physicalTags.length > 0);
  const receiptTab = tab === "invoice" || tab === "mini-invoice";
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-pos-link">
            Workset · {order.orderNumber}
          </p>
          <h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">
            {order.customer.name}
          </h2>
          <p className="mt-1 text-xs text-pos-copy">
            {order.invoiceNumber || "No invoice"} · {tags.length} garment tag
            {tags.length === 1 ? "" : "s"} · {containerTags.length} bag tag
            {containerTags.length === 1 ? "" : "s"} · due{" "}
            {order.expectedDeliveryDate}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-lg border border-pos-line bg-pos-paper text-pos-copy transition hover:bg-pos-wash"
            aria-label="Close live workset"
            title="Close workset"
          >
            <X className="h-4 w-4" />
          </button>
          {receiptTab ? (
            <button
              type="button"
              disabled={!canPrint}
              onClick={() => onPrint("all")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-pos-brand px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              Print invoice
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!canPrint}
                onClick={() => onPrint("all")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-pos-brand px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                title="Prints every tag of this order, first to last, as one batch"
              >
                <Printer className="h-3.5 w-3.5" />
                Print all ({physicalTags.length})
              </button>
              <button
                type="button"
                disabled={!canPrint || selectedRows.length === 0}
                onClick={() => onPrint("selected")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-pos-line bg-pos-paper px-3 py-2 text-xs font-bold text-pos-ink disabled:opacity-40"
                title="Prints only the tags you ticked"
              >
                <Printer className="h-3.5 w-3.5" />
                Print selected ({selectedRows.length})
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!canPrint}
            onClick={onPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-pos-line bg-pos-paper px-3 py-2 text-xs font-bold text-pos-ink disabled:opacity-40"
            title={receiptTab ? "Download this document" : selectedRows.length ? "Downloads the ticked tags as a barcode PDF" : "Downloads all tags as a barcode PDF"}
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF{!receiptTab && selectedRows.length ? ` (${selectedRows.length})` : ""}
          </button>
        </div>
      </header>
      <nav aria-label="Document type" className="mt-6 flex min-h-[44px] shrink-0 gap-1 overflow-x-auto border-b border-pos-line">
        {tabs.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-xs font-bold ${tab === value ? "border-pos-brand text-pos-ink" : "border-transparent text-pos-copy hover:text-pos-ink"}`}
          >
            {value === "history" ? (
              <History className="mr-1 inline h-3.5 w-3.5" />
            ) : null}
            {label}
          </button>
        ))}
      </nav>
      {notice ? (
        <div className="mt-4 flex items-start justify-between gap-3 rounded-[10px] border border-pos-brand bg-pos-wash px-3 py-2.5 text-xs font-semibold text-pos-ink">
          <span>
            <Check className="mr-1.5 inline h-4 w-4" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss print notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
      {tab === "history" ? (
        <PrintHistory jobs={jobs} />
      ) : tab === "invoice" || tab === "mini-invoice" ? (
        <InvoicePreview order={order} compact={tab === "mini-invoice"} />
      ) : (
          <TagBatch
            kind={tab === "bag-tags" ? "container" : "garment"}
            tags={physicalTags}
            settings={settings}
            formatOverride={formatOverride}
            onFormatChange={onFormatChange}
            selectedTags={selectedTags}
          selectedRows={selectedRows}
          allSelected={allSelected}
          setSelectedTags={setSelectedTags}
        />
      )}
    </>
  );
}

function TagBatch({
  kind,
  tags,
  settings,
  formatOverride,
  onFormatChange,
  selectedTags,
  selectedRows,
  allSelected,
  setSelectedTags,
}: {
  kind: "garment" | "container";
  tags: PrintTag[];
  settings?: PrintSettings;
  formatOverride: TagFormatOverride | null;
  onFormatChange: (next: TagFormatOverride) => void;
  selectedTags: string[];
  selectedRows: PrintTag[];
  allSelected: boolean;
  setSelectedTags: (value: string[]) => void;
}) {
  const container = kind === "container";
  return (
    <>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-base text-pos-ink font-figure font-bold">
            {container ? "Bag / container tag batch" : "Garment tag batch"}
          </p>
          <p className="text-xs text-pos-copy">
            {container
              ? "Explicit container identities keep bulk handling and handoffs accountable."
              : "Order-wide sequence makes missing pieces visible at assembly."}
          </p>
        </div>
        <div className="flex gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() =>
              setSelectedTags(
                allSelected
                  ? []
                  : tags.map(
                      (tag) => tag.containerId || tag.unitId || tag.tagNumber,
                    ),
              )
            }
            className="rounded-lg border border-pos-line bg-pos-paper px-3 py-2"
          >
            {allSelected ? "Clear" : "Select all"}
          </button>
          <span className="rounded-lg bg-pos-wash px-3 py-2 text-pos-ink">
            {selectedRows.length} selected
          </span>
        </div>
      </div>
      <div className="mt-5">
        <LabelPrinterPanel
          defaultOpen={false}
          labelSize={(() => {
            const format = resolveTagFormat(settings?.tagTemplate);
            return { widthMm: format.widthMm, heightMm: format.heightMm, dpi: format.dpi, thermal: format.kind !== "a4" };
          })()}
        />
      </div>
      {tags.length ? (
        <TagFormatBar
          settings={settings}
          override={formatOverride}
          onChange={onFormatChange}
          sampleTag={tags[0]}
        />
      ) : null}
      <div className="mt-5 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {tags.map((tag) => {
          const id = tag.containerId || tag.unitId || tag.tagNumber;
          return (
              <TagLabelPreview
                key={id}
                tag={tag}
                settings={settings}
                selected={selectedTags.includes(id)}
              onToggle={() =>
                setSelectedTags(
                  selectedTags.includes(id)
                    ? selectedTags.filter((item) => item !== id)
                    : [...selectedTags, id],
                )
              }
            />
          );
        })}
      </div>
      {!tags.length ? (
        <div className="mt-5 rounded-[10px] border border-dashed border-pos-field px-6 py-14 text-center text-sm text-pos-copy">
          {container
            ? "No explicit bag/container tags were created for this order. Add a bag count when booking a weight or bulk line."
            : "This order has no physical garment tags. Weight-based items do not fabricate piece tags."}
        </div>
      ) : null}
    </>
  );
}
function InvoicePreview({
  order,
  compact,
}: {
  order: Detail;
  compact: boolean;
}) {
  return (
    <div
      className={`mx-auto mt-6 rounded-[10px] border border-dashed border-pos-field bg-pos-paper p-5 ${compact ? "max-w-sm" : "max-w-xl"}`}
    >
      <div className="flex items-start justify-between border-b border-pos-line pb-4">
        <div>
          <p className="text-xl text-pos-ink font-figure font-bold">Shotlin Laundry POS</p>
          <p className="mt-1 text-xs text-pos-copy">
            {order.fulfillmentMode} · Due {order.expectedDeliveryDate}
          </p>
        </div>
        <span className="rounded-lg bg-pos-wash px-2 py-1 text-xs font-bold text-pos-link">
          {compact ? "MINI" : "RECEIPT"}
        </span>
      </div>
      <div className="mt-4 space-y-2">
        {order.receipt.items.map((item) => (
          <div
            key={`${item.garmentName}:${item.serviceName}`}
            className="flex justify-between text-sm"
          >
            <span>
              {item.garmentName} × {item.qty}
              <small className="ml-1 text-xs text-pos-copy">
                {item.serviceName}
              </small>
            </span>
            <strong>{formatINR(item.amount)}</strong>
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-pos-line pt-3">
        {summaryRows({
          subtotal: order.receipt.subtotal,
          charges: order.receipt.charges,
          discounts: order.receipt.discounts,
          taxAmount: order.receipt.taxAmount,
          taxRate: order.receipt.taxRate,
          breakdown: order.receipt.breakdown,
        }).map((row, index) => (
          <div key={row.key} className={`flex justify-between text-sm ${index > 0 ? "mt-1" : ""}`}>
            <span>{row.label}</span>
            <span className="tabular-nums">
              {row.kind === "discount" ? "−" : ""}
              {formatMoney(row.amount)}
            </span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-pos-line pt-2 text-xl font-figure font-bold">
          <span>Grand total</span>
          <span className="tabular-nums">{formatMoney(order.receipt.grandTotal)}</span>
        </div>
      </div>
    </div>
  );
}
function PrintHistory({ jobs }: { jobs: PrintJob[] }) {
  return (
    <div className="mt-5 overflow-hidden rounded-[10px] border border-pos-line bg-pos-paper">
      <div className="grid grid-cols-[1fr_110px_110px] gap-3 border-b border-pos-line bg-pos-paper px-4 py-3 text-xs font-bold text-pos-copy">
        <span>Document</span>
        <span>Status</span>
        <span>When</span>
      </div>
      {jobs.length ? (
        jobs.map((job) => (
          <div
            key={job.id}
            className="grid grid-cols-[1fr_110px_110px] gap-3 border-b border-pos-line px-4 py-3 text-xs"
          >
            <span>
              <strong className="block text-pos-ink">
                {job.documentType}
              </strong>
              <span className="text-pos-copy">
                {job.requestedCopies} copies · {job.templateId}
              </span>
            </span>
            <span className="font-bold text-pos-link">{job.status}</span>
            <span className="text-pos-copy">
              {new Date(job.createdAt).toLocaleString()}
            </span>
          </div>
        ))
      ) : (
        <p className="px-4 py-12 text-center text-sm text-pos-copy">
          No print actions recorded for this order.
        </p>
      )}
    </div>
  );
}
