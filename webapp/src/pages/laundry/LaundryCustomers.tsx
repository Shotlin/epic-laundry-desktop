import { type FormEvent, useDeferredValue, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  CircleAlert,
  Clock3,
  Gift,
  History,
  MapPin,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
  UserRound,
  WalletCards,
} from "lucide-react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import CustomersDesk from "@/pages/laundry/CustomersDesk";
import { apiGet, apiPatch, apiPost, apiPostOffline } from "@/lib/api";
import { formatINR, formatMoney } from "@/lib/utils";
import VisualEmptyState from "@/components/laundry/VisualEmptyState";
import { isWebOnly, sessionFromStoredCloud } from "@/lib/cloudAuth";
import { canUseUi } from "@/lib/permissions";

type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  preferredContact?: "Phone" | "WhatsApp" | "Email" | "None";
  servicePreferences?: string;
  marketingConsent?: boolean;
  matchedBy?: string;
};
type CustomerInsights = {
  asOf: string;
  policy: {
    newWithinDays: number;
    activeWithinDays: number;
    atRiskAfterDays: number;
    lapsedAfterDays: number;
    cancelledOrdersExcluded: boolean;
    note: string;
  };
  summary: {
    totalCustomers: number;
    customersWithOrders: number;
    repeatCustomers: number;
    newCustomers: number;
    atRiskCustomers: number;
    lapsedCustomers: number;
    consentedCustomers: number;
    contactEligibleCustomers: number;
    revenue: number;
  };
  bySegment: Record<string, number>;
  customers: Array<{
    customerId: string;
    name: string;
    phone: string;
    email: string;
    segment: string;
    segmentLabel: string;
    orderCount: number;
    revenue: number;
    lastOrderDate: string | null;
    daysSinceLastOrder: number | null;
    marketingConsent: boolean;
    preferredContact: string;
    contactEligible: boolean;
    recommendation: string;
  }>;
  issues: Array<{
    customerId: string;
    orderId?: string;
    code: string;
    message: string;
  }>;
};
type Address = {
  id: string;
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  isDefault: boolean;
  active: boolean;
};
type MarketplaceCustomerLink = {
  id: string;
  customerId: string;
  channel: string;
  externalCustomerId: string;
  status: "Active" | "Revoked";
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};
type MarketplaceCustomerOrder = {
  id: string;
  externalOrderId: string;
  orderNumber: string;
  channel: string;
  state: string;
  paymentState: string;
  updatedAt: string;
};
type Profile = {
  customer: Customer;
  consents: Array<{
    id: string;
    type: string;
    granted: boolean;
    capturedAt: string;
    source: string;
  }>;
  metrics: {
    revenue: number;
    orderBalance: number;
    walletBalance?: number;
    rewardPoints?: number;
    lastVisit: string | null;
    currentPackage?: string | null;
    orderStatus?: Record<string, number>;
  };
  addresses: Address[];
  orders: Array<{
    id: string;
    orderNumber: string;
    orderDate: string;
    state: string;
    grandTotal: number;
    invoice: string | null;
    paymentStatus: string;
    fulfillmentMode?: string;
    expectedDeliveryDate?: string;
    serviceZone?: string;
    deliveryAddress?: string;
    notes?: string;
    items?: Array<{ garment: string; service: string; qty: number }>;
  }>;
  marketplace: {
    links: MarketplaceCustomerLink[];
    orders: MarketplaceCustomerOrder[];
  };
  ledger: Array<{
    id: string;
    entryDate: string;
    entryType: string;
    debit: number;
    credit: number;
    referenceId: string;
    reason: string;
  }>;
  wallet: Array<{
    id: string;
    entryDate: string;
    entryType: string;
    amount: number;
    reason: string;
  }>;
  rewards: Array<{
    id: string;
    entryDate: string;
    points: number;
    reason: string;
  }>;
  timeline: Array<{
    at: string;
    type: string;
    label: string;
    amount: number;
    reason: string;
  }>;
  reconciliation: { note: string };
};
type AddressDraft = {
  id?: string;
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  isDefault: boolean;
};
type PrivacyRequest = {
  id: string;
  customerId: string;
  type: "Export" | "Correction" | "Erasure";
  state: "Open" | "Completed" | "Rejected";
  requestedAt: string;
  completedAt?: string;
  outcome?: string;
};
type PrivacyExport = {
  exportId: string;
  exportedAt: string;
  checksum: string;
  scope: string;
  data: unknown;
};
type NewCustomer = {
  name: string;
  phone: string;
  email: string;
  address: string;
  openingBalance: string;
  notes: string;
  preferredContact: "Phone" | "WhatsApp" | "Email" | "None";
  servicePreferences: string;
  marketingConsent: boolean;
};
const blank: NewCustomer = {
  name: "",
  phone: "",
  email: "",
  address: "",
  openingBalance: "",
  notes: "",
  preferredContact: "Phone",
  servicePreferences: "",
  marketingConsent: false,
};

export default function LaundryCustomers() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  if (!id && searchParams.get("new") === "1") return <CustomerDirectory startNew />;
  if (id) return <CustomerWorkCard id={id} />;
  return <CustomersDesk />;
}

function CustomerDirectory({ startNew = false }: { startNew?: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [showNew, setShowNew] = useState(startNew);
  const [draft, setDraft] = useState<NewCustomer>(blank);
  const customers = useQuery({
    queryKey: ["laundry-customers", deferred],
    queryFn: () =>
      apiGet<Customer[]>(
        `/laundry/customers?search=${encodeURIComponent(deferred)}`,
      ),
  });
  const insights = useQuery({
    queryKey: ["customer-insights"],
    queryFn: () => apiGet<CustomerInsights>("/laundry/customer-insights"),
    staleTime: 30_000,
  });
  const create = useMutation({
    mutationFn: () =>
      apiPostOffline<Customer>(
        "/laundry/customers",
        { ...draft, openingBalance: Number(draft.openingBalance) || 0 },
        "party",
      ),
    onSuccess: (customer) => {
      queryClient.invalidateQueries({ queryKey: ["laundry-customers"] });
      navigate(`/laundry/customers/${customer.id}`);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">
            Customer directory
          </h1>
          <p className="mt-1 text-sm text-pos-copy">
            Search by name, mobile, or an invoice associated with an order.
          </p>
        </div>
        <button
          onClick={() => setShowNew((open) => !open)}
          className="inline-flex w-fit items-center gap-2 rounded-xl bg-pos-brand px-4 py-2.5 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          New customer
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="font-semibold text-pos-copy">Customers and orders stay separate so each team has one clear workspace.</span>
        <Link to="/laundry/orders" className="inline-flex items-center gap-1 font-bold text-brand-700 hover:text-brand-900">
          Open Store Orders <ArrowLeft className="h-3.5 w-3.5 rotate-180" aria-hidden="true" />
        </Link>
      </div>
      {showNew ? (
        <CustomerForm
          draft={draft}
          setDraft={setDraft}
          onSubmit={submit}
          error={create.error}
          pending={create.isPending}
          submitText="Create customer account"
          includeOpening
          cancel={() => { setShowNew(false); setDraft(blank); navigate("/laundry/customers"); }}
        />
      ) : null}
      <div className="relative mt-6 max-w-2xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-copy" />
        <input
          autoFocus
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, mobile or invoice number"
          className="h-12 w-full rounded-xl border border-pos-line bg-pos-paper pl-10 pr-4 text-sm outline-none ring-pos-brand focus:ring-2"
        />
      </div>
      <CustomerInsightsPanel
        data={insights.data}
        loading={insights.isLoading}
        error={insights.isError}
      />
      <section className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {customers.isLoading ? (
          <p className="col-span-full py-16 text-center text-sm text-pos-copy">
            Searching local customer records…
          </p>
        ) : (
          customers.data?.map((customer) => (
            <button
              key={customer.id}
              onClick={() => navigate(`/laundry/customers/${customer.id}`)}
              className="group rounded-xl border border-pos-line bg-pos-paper p-5 text-left transition hover:border-pos-brand"
            >
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-pos-wash text-pos-link">
                  <UserRound className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xl text-pos-ink font-figure font-bold">
                    {customer.name}
                  </p>
                  <p className="mt-0.5 text-sm text-pos-copy">
                    {customer.phone}
                  </p>
                  {customer.matchedBy === "invoice" ? (
                    <span className="mt-2 inline-block rounded-full bg-pos-warnwash px-2 py-0.5 text-xs font-bold tracking-wider text-pos-warn">
                      Invoice match
                    </span>
                  ) : null}
                </div>
              </div>
              <p className="mt-4 truncate text-xs text-pos-copy">
                {customer.address || "No address on file"}
              </p>
            </button>
          ))
        )}
        {customers.data?.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-pos-line bg-pos-paper">
            <VisualEmptyState kind="customers" title="No matching customers" detail="Try another name, phone, or invoice—or add the first customer for this branch." action={<button type="button" onClick={() => setShowNew(true)} className="rounded-xl bg-pos-brand px-3 py-2 text-xs font-bold text-white">Add customer</button>} />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function CustomerWorkCard({ id }: { id: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"activity" | "ledger" | "wallet">(
    "activity",
  );
  const [walletAmount, setWalletAmount] = useState("");
  const [walletReason, setWalletReason] = useState("");
  const [rewardPoints, setRewardPoints] = useState("");
  const [rewardReason, setRewardReason] = useState("");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [addressEditor, setAddressEditor] = useState<AddressDraft | null>(null);
  const profile = useQuery({
    queryKey: ["customer-profile", id],
    queryFn: () => apiGet<Profile>(`/laundry/customers/${id}`),
  });
  const session = useQuery({
    queryKey: ["auth-session"],
    queryFn: () =>
      isWebOnly
        ? Promise.resolve(sessionFromStoredCloud())
        : apiGet<{ user: { roles: string[] } | null }>("/auth/session"),
  });
  const roles = session.data?.user?.roles;
  const canEditCustomer = canUseUi(roles, "customers.edit");
  const canManageMarketplace = !isWebOnly && canUseUi(roles, "settings.manage");
  const canManagePrivacy = !isWebOnly && canUseUi(roles, "settings.manage");
  const canManageWallet = !isWebOnly && canUseUi(roles, "wallet.manage");
  const canManageRewards = !isWebOnly && canUseUi(roles, "rewards.manage");
  const update = useMutation({
    mutationFn: (customer: Customer) =>
      apiPatch<Customer>(`/laundry/customers/${id}`, customer),
    onSuccess: () => {
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
      queryClient.invalidateQueries({ queryKey: ["laundry-customers"] });
    },
  });
  const wallet = useMutation({
    mutationFn: (type: "Credit" | "Debit") =>
      apiPost(`/laundry/customers/${id}/wallet`, {
        type,
        amount: Number(walletAmount),
        reason: walletReason,
      }),
    onSuccess: () => {
      setWalletAmount("");
      setWalletReason("");
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
    },
  });
  const reward = useMutation({
    mutationFn: () =>
      apiPost(`/laundry/customers/${id}/rewards`, {
        points: Number(rewardPoints),
        reason: rewardReason,
      }),
    onSuccess: () => {
      setRewardPoints("");
      setRewardReason("");
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
    },
  });
  const saveAddress = useMutation({
    mutationFn: (draft: AddressDraft) =>
      draft.id
        ? apiPatch<Address>(
            `/laundry/customers/${id}/addresses/${draft.id}`,
            draft,
          )
        : apiPost<Address>(`/laundry/customers/${id}/addresses`, draft),
    onSuccess: () => {
      setAddressEditor(null);
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
    },
  });
  const archiveAddress = useMutation({
    mutationFn: (addressId: string) =>
      apiPost(`/laundry/customers/${id}/addresses/${addressId}/archive`, {}),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] }),
  });
  const [externalCustomerId, setExternalCustomerId] = useState("");
  const [externalChannel, setExternalChannel] = useState<
    "CUSTOMER_APP" | "WEBSITE" | "VENDOR_APP" | "MARKETPLACE"
  >("CUSTOMER_APP");
  const linkMarketplaceCustomer = useMutation({
    mutationFn: () =>
      apiPost("/marketplace/customer-links", {
        customerId: id,
        channel: externalChannel,
        externalCustomerId: externalCustomerId.trim(),
      }),
    onSuccess: () => {
      setExternalCustomerId("");
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
    },
  });
  const revokeMarketplaceCustomer = useMutation({
    mutationFn: (linkId: string) =>
      apiPost(`/marketplace/customer-links/${linkId}/revoke`, {}),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] }),
  });
  const privacyRequests = useQuery({
    queryKey: ["customer-privacy-requests", id],
    queryFn: () =>
      apiGet<PrivacyRequest[]>(
        `/laundry/privacy-requests?customerId=${encodeURIComponent(id)}`,
      ),
    enabled: canManagePrivacy,
  });
  const privacyExport = useMutation({
    mutationFn: () =>
      apiGet<PrivacyExport>(`/laundry/customers/${id}/privacy-export`),
  });
  const openPrivacyRequest = useMutation({
    mutationFn: (input: {
      type: PrivacyRequest["type"];
      details?: Record<string, string>;
    }) =>
      apiPost<PrivacyRequest>(
        `/laundry/customers/${id}/privacy-requests`,
        input,
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["customer-privacy-requests", id],
      }),
  });
  const completePrivacyRequest = useMutation({
    mutationFn: (requestId: string) =>
      apiPost<PrivacyRequest>(
        `/laundry/privacy-requests/${requestId}/complete`,
        { legalHold: false },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["customer-privacy-requests", id],
      });
      queryClient.invalidateQueries({ queryKey: ["customer-profile", id] });
    },
  });
  const [correction, setCorrection] = useState({
    name: "",
    phone: "",
    email: "",
  });
  if (profile.isLoading)
    return (
      <div className="grid h-80 place-items-center text-sm text-pos-copy">
        Opening customer work card…
      </div>
    );
  if (profile.isError || !profile.data)
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
        <p className="font-semibold">
          {(profile.error as Error & { status?: number })?.status === 403
            ? "Your role cannot open this customer profile."
            : (profile.error as Error & { status?: number })?.status === 404
              ? "This customer record could not be found in the current store."
              : "This customer record could not be loaded."}
        </p>
        {(profile.error as Error & { status?: number })?.status !== 403 &&
        (profile.error as Error & { status?: number })?.status !== 404 ? (
          <button
            type="button"
            onClick={() => profile.refetch()}
            className="mt-3 rounded-lg bg-pos-paper px-3 py-2 text-sm font-semibold text-rose-800 ring-1 ring-rose-300"
          >
            Retry
          </button>
        ) : null}
        <Link
          to="/laundry/orders?view=customers"
          className="ml-3 inline-block text-sm font-semibold underline"
        >
          Back to customers
        </Link>
      </div>
    );
  const data = profile.data;
  const entries =
    mode === "ledger"
      ? data.ledger.map((entry) => ({
          id: entry.id,
          at: entry.entryDate,
          label: entry.entryType,
          amount: entry.debit - entry.credit,
          reason: entry.reason,
        }))
      : mode === "wallet"
        ? data.wallet.map((entry) => ({
            id: entry.id,
            at: entry.entryDate,
            label: `Wallet ${entry.entryType}`,
            amount: entry.entryType === "Debit" ? -entry.amount : entry.amount,
            reason: entry.reason,
          }))
        : data.timeline.map((entry, index) => ({
            id: `${entry.type}-${index}`,
            at: entry.at,
            label: entry.label,
            amount: entry.amount,
            reason: entry.reason,
          }));
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
      {isWebOnly ? (
        <p className="rounded-xl border border-pos-field bg-pos-paper px-4 py-3 text-sm leading-5 text-pos-copy">
          Name, e-mail, notes and addresses you save here are kept by your store only — the customer's own LNDRY account is never changed.
          LNDRY wallet, rewards and privacy tools are not part of the website.
        </p>
      ) : null}
      <button
        onClick={() => navigate("/laundry/customers")}
        className="inline-flex items-center gap-2 text-sm font-semibold text-pos-link"
      >
        <ArrowLeft className="h-4 w-4" />
        Customer directory
      </button>
      {editing ? (
        <CustomerForm
          draft={{
            ...editing,
            openingBalance: "",
            preferredContact: editing.preferredContact || "Phone",
            servicePreferences: editing.servicePreferences || "",
            marketingConsent: editing.marketingConsent === true,
          }}
          setDraft={(next) =>
            setEditing({
              ...editing,
              name: next.name,
              phone: next.phone,
              email: next.email,
              address: next.address,
              notes: next.notes,
              preferredContact: next.preferredContact,
              servicePreferences: next.servicePreferences,
              marketingConsent: next.marketingConsent,
            })
          }
          onSubmit={(event) => {
            event.preventDefault();
            if (editing) update.mutate(editing);
          }}
          error={update.error}
          pending={update.isPending}
          submitText="Save customer changes"
          cancel={() => setEditing(null)}
        />
      ) : null}
      <header className="mt-4 rounded-xl bg-[#17151f] p-6 text-[#eef4ef]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">{data.customer.name}</h1>
            <p className="mt-2 text-sm text-[#c6d6d0]">
              {data.customer.phone}
              {data.customer.email ? ` · ${data.customer.email}` : ""}
            </p>
            {data.customer.address ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-pos-copy">
                <MapPin className="h-3.5 w-3.5" />
                {data.customer.address}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-pos-warn">
              {data.metrics.lastVisit
                ? `Last visit ${data.metrics.lastVisit}`
                : "No orders yet"}
            </span>
            {canEditCustomer ? (
              <button
                type="button"
                onClick={() => setEditing(data.customer)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            ) : null}
          </div>
        </div>
      </header>
      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric
          label="Revenue"
          value={formatMoney(data.metrics.revenue)}
          accent="text-pos-link"
        />
        <Metric
          label="Order balance"
          value={formatMoney(data.metrics.orderBalance)}
          accent={
            data.metrics.orderBalance > 0 ? "text-pos-danger" : "text-pos-link"
          }
        />
        <Metric
          label="Wallet balance"
          value={data.metrics.walletBalance === undefined ? "Not synced" : formatMoney(data.metrics.walletBalance)}
          accent="text-pos-copy"
        />
        <Metric
          label="Reward points"
          value={data.metrics.rewardPoints === undefined ? "Not synced" : String(data.metrics.rewardPoints)}
          accent="text-pos-warn"
        />
        <Metric
          label="Active care"
          value={data.metrics.currentPackage === undefined ? "Not synced" : data.metrics.currentPackage || "None"}
          accent="text-pos-copy"
        />
      </section>
      {data.metrics.orderStatus ? <CustomerOrderJourney statuses={data.metrics.orderStatus} /> : null}
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        <section className="rounded-xl border border-pos-line bg-pos-paper">
          <div className="flex flex-wrap gap-2 border-b border-pos-line p-4">
            {(isWebOnly ? (["activity"] as const) : (["activity", "ledger", "wallet"] as const)).map((tab) => (
              <button
                key={tab}
                onClick={() => setMode(tab)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === tab ? "bg-pos-brand text-white" : "text-pos-copy hover:bg-pos-soft"}`}
              >
                {tab === "activity"
                  ? "Timeline"
                  : tab === "ledger"
                    ? "Customer ledger"
                    : "Wallet history"}
              </button>
            ))}
          </div>
          <div className="divide-y divide-pos-line">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-start justify-between gap-4 p-4"
              >
                <div>
                  <p className="font-semibold text-pos-ink">{entry.label}</p>
                  <p className="mt-1 text-xs text-pos-copy">
                    {entry.at}
                    {entry.reason ? ` · ${entry.reason}` : ""}
                  </p>
                </div>
                <span
                  className={`font-semibold tabular-nums ${entry.amount < 0 ? "text-pos-danger" : "text-pos-link"}`}
                >
                  {entry.amount < 0 ? "−" : "+"}
                  {formatMoney(Math.abs(entry.amount))}
                </span>
              </div>
            ))}
            {entries.length === 0 ? (
              <VisualEmptyState
                kind={mode === "wallet" ? "finance" : "orders"}
                compact
                title={mode === "wallet" ? "No wallet movements yet" : "No customer activity yet"}
                detail={mode === "ledger" ? "Ledger entries will appear when this customer has an invoice or balance movement." : "Timeline events will appear as this customer books, pays, and collects orders."}
              />
            ) : null}
          </div>
          <p className="border-t border-pos-line p-4 text-xs text-pos-copy">
            {data.reconciliation.note}
          </p>
        </section>
        <aside className="space-y-5">
          <section className="rounded-xl border border-pos-line bg-pos-paper p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-pos-link" />
                <h2 className="text-xl text-pos-ink font-figure font-bold">
                  Order history
                </h2>
              </div>
              {canEditCustomer ? <button
                type="button"
                onClick={() =>
                  setAddressEditor({
                    id: "",
                    label: "Home",
                    line1: "",
                    line2: "",
                    city: "",
                    state: "",
                    postalCode: "",
                    isDefault: data.addresses.length === 0,
                  })
                }
                className="rounded-lg bg-pos-wash px-2.5 py-1.5 text-xs font-bold text-pos-ink"
              >
                Add address
              </button> : null}
            </div>
            <div className="mt-4 space-y-3">
              {data.orders.map((order) => (
                <Link
                  key={order.id}
                  to={`/laundry/orders/${encodeURIComponent(order.id)}`}
                  className="block rounded-xl border border-pos-line bg-pos-paper p-3 transition hover:border-brand-300 hover:bg-brand-50/40"
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-brand-700">
                      {order.orderNumber}
                    </span>
                    <span className="font-bold">
                      {formatMoney(order.grandTotal)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-pos-copy">
                    {order.orderDate} · {order.state} · {order.paymentStatus}
                  </p>
                </Link>
              ))}
              {data.orders.length === 0 ? (
                <VisualEmptyState
                  kind="orders"
                  compact
                  title="No orders yet"
                  detail="The customer’s first booking will appear here with its status and invoice reference."
                />
              ) : null}
            </div>
          </section>
          <section className="rounded-xl border border-pos-line bg-pos-paper p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xl text-pos-ink font-figure font-bold">
                  Saved addresses
                </h2>
              </div>
              <span className="rounded-full bg-pos-wash px-2 py-1 text-xs font-bold text-pos-link">
                {data.addresses.filter((address) => address.active).length}
              </span>
            </div>
            <div className="mt-4 space-y-2">
              {data.addresses
                .filter((address) => address.active)
                .map((address) => (
                  <div
                    key={address.id}
                    className="rounded-xl border border-pos-line bg-pos-paper p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-pos-ink">
                          {address.label}{" "}
                          {address.isDefault ? (
                            <span className="ml-1 rounded-full bg-pos-warnwash px-1.5 py-0.5 text-xs font-bold tracking-wider text-pos-warn">
                              Default
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-pos-copy">
                          {[
                            address.line1,
                            address.line2,
                            address.city,
                            address.state,
                            address.postalCode,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {canEditCustomer ? <>
                        <button
                          type="button"
                          onClick={() => setAddressEditor(address)}
                          className="rounded-lg px-2 py-1 text-xs font-bold text-pos-link hover:bg-pos-wash"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm("Archive this saved address? Existing orders and financial history will not change.")) {
                              archiveAddress.mutate(address.id);
                            }
                          }}
                          disabled={archiveAddress.isPending}
                          className="rounded-lg px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                        >
                          Archive
                        </button>
                        </> : null}
                      </div>
                    </div>
                  </div>
                ))}
              {!data.addresses.some((address) => address.active) ? (
                <div className="rounded-xl bg-pos-paper">
                  <VisualEmptyState
                    kind="customers"
                    compact
                    title="No saved addresses yet"
                    detail="Add a pickup or delivery address when this customer needs one."
                  />
                </div>
              ) : null}
            </div>
            {addressEditor && canEditCustomer ? (
              <AddressEditor
                initial={addressEditor}
                pending={saveAddress.isPending}
                error={saveAddress.error}
                onCancel={() => setAddressEditor(null)}
                onSave={(draft) => saveAddress.mutate(draft)}
              />
            ) : null}
          </section>
          {!isWebOnly ? <MarketplaceIdentityPanel
            data={data.marketplace}
            owner={canManageMarketplace}
            externalCustomerId={externalCustomerId}
            setExternalCustomerId={setExternalCustomerId}
            externalChannel={externalChannel}
            setExternalChannel={setExternalChannel}
            link={{
              isPending: linkMarketplaceCustomer.isPending,
              isError: linkMarketplaceCustomer.isError,
              error: linkMarketplaceCustomer.error,
            }}
            onLink={() => linkMarketplaceCustomer.mutate()}
            revoke={{
              isPending: revokeMarketplaceCustomer.isPending,
              isError: revokeMarketplaceCustomer.isError,
              error: revokeMarketplaceCustomer.error,
            }}
            onRevoke={(linkId) => revokeMarketplaceCustomer.mutate(linkId)}
          /> : null}
          {!isWebOnly ? <section className="rounded-xl border border-pos-line bg-pos-paper p-5">
            <div className="flex items-center gap-2">
              <UserRound className="h-5 w-5 text-pos-link" />
              <div>
                <h2 className="text-xl text-pos-ink font-figure font-bold">
                  Service profile
                </h2>
              </div>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-pos-copy">Preferred contact</dt>
                <dd className="font-semibold text-pos-ink">
                  {data.customer.preferredContact || "Phone"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-pos-copy">Service preferences</dt>
                <dd className="max-w-[170px] text-right font-semibold text-pos-ink">
                  {data.customer.servicePreferences || "None recorded"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-pos-copy">Marketing consent</dt>
                <dd
                  className={`font-semibold ${data.customer.marketingConsent ? "text-pos-ink" : "text-pos-copy"}`}
                >
                  {data.customer.marketingConsent ? "Granted" : "Not granted"}
                </dd>
              </div>
            </dl>
          </section> : null}
          {canManagePrivacy ? (
            <>
              <PrivacyControls
                customerId={id}
                requests={privacyRequests.data || []}
                exportState={privacyExport}
                correction={correction}
                setCorrection={setCorrection}
                openRequest={openPrivacyRequest}
                completeRequest={completePrivacyRequest}
              />
            </>
          ) : null}
          {canManageWallet || canManageRewards ? (
            <section className="rounded-xl bg-pos-wash p-5">
              <div className="flex items-center gap-2">
                <WalletCards className="h-5 w-5 text-pos-link" />
                <h2 className="text-xl text-pos-ink font-figure font-bold">
                  Account adjustments
                </h2>
              </div>
              <p className="mt-1 text-xs leading-5 text-pos-copy">
                Each change is recorded with the reason you enter. Check the amount or points before saving.
              </p>
              {canManageWallet ? <div className="mt-4 rounded-xl border border-pos-line bg-pos-paper p-3">
                <h3 className="text-sm font-bold text-pos-ink">Wallet adjustment</h3>
                <label className="mt-3 block text-xs font-semibold text-pos-copy">Amount (₹)
                  <input aria-label="Wallet amount in rupees" value={walletAmount} onChange={(event) => setWalletAmount(event.target.value)} type="number" min="0.01" step="0.01" className="mt-1 h-10 w-full rounded-lg border border-pos-line px-3 text-sm font-normal text-pos-ink outline-none focus:ring-2 focus:ring-pos-brand" />
                </label>
                <label className="mt-2 block text-xs font-semibold text-pos-copy">Reason
                  <input aria-label="Wallet adjustment reason" value={walletReason} onChange={(event) => setWalletReason(event.target.value)} maxLength={500} className="mt-1 h-10 w-full rounded-lg border border-pos-line px-3 text-sm font-normal text-pos-ink outline-none focus:ring-2 focus:ring-pos-brand" />
                </label>
                {wallet.isError ? <ErrorText error={wallet.error} /> : null}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" disabled={!Number.isFinite(Number(walletAmount)) || Number(walletAmount) <= 0 || !walletReason.trim() || wallet.isPending} onClick={() => wallet.mutate("Credit")} className="rounded-lg bg-pos-brand px-2 py-2 text-xs font-bold text-white disabled:opacity-50">Credit wallet</button>
                  <button type="button" disabled={!Number.isFinite(Number(walletAmount)) || Number(walletAmount) <= 0 || !walletReason.trim() || Number(walletAmount) > (data.metrics.walletBalance || 0) || wallet.isPending} onClick={() => wallet.mutate("Debit")} className="rounded-lg border border-pos-line px-2 py-2 text-xs font-bold text-pos-link disabled:opacity-50">Debit wallet</button>
                </div>
                {Number(walletAmount) > (data.metrics.walletBalance || 0) ? <p className="mt-2 text-xs text-amber-800">The debit amount is higher than the available wallet balance.</p> : null}
              </div> : null}
              {canManageRewards ? <div className="mt-3 rounded-xl border border-pos-line bg-pos-paper p-3">
                <h3 className="text-sm font-bold text-pos-ink">Reward points adjustment</h3>
                <label className="mt-3 block text-xs font-semibold text-pos-copy">Points (use a negative number to remove points)
                  <input aria-label="Reward points adjustment" value={rewardPoints} onChange={(event) => setRewardPoints(event.target.value)} type="number" step="1" className="mt-1 h-10 w-full rounded-lg border border-pos-line px-3 text-sm font-normal text-pos-ink outline-none focus:ring-2 focus:ring-pos-brand" />
                </label>
                <label className="mt-2 block text-xs font-semibold text-pos-copy">Reason
                  <input aria-label="Reward adjustment reason" value={rewardReason} onChange={(event) => setRewardReason(event.target.value)} maxLength={500} className="mt-1 h-10 w-full rounded-lg border border-pos-line px-3 text-sm font-normal text-pos-ink outline-none focus:ring-2 focus:ring-pos-brand" />
                </label>
                {reward.isError ? <ErrorText error={reward.error} /> : null}
                <button type="button" disabled={!Number.isInteger(Number(rewardPoints)) || Number(rewardPoints) === 0 || !rewardReason.trim() || reward.isPending} onClick={() => reward.mutate()} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-pos-brand px-2 py-2 text-xs font-bold text-pos-ink disabled:opacity-50">
                  <Gift className="h-3.5 w-3.5" /> Save reward adjustment
                </button>
              </div> : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

type MarketplaceChannel =
  "CUSTOMER_APP" | "WEBSITE" | "VENDOR_APP" | "MARKETPLACE";
type MarketplaceMutationState = {
  isPending: boolean;
  isError: boolean;
  error: unknown;
};

function MarketplaceIdentityPanel({
  data,
  owner,
  externalCustomerId,
  setExternalCustomerId,
  externalChannel,
  setExternalChannel,
  link,
  onLink,
  revoke,
  onRevoke,
}: {
  data: {
    links: MarketplaceCustomerLink[];
    orders: MarketplaceCustomerOrder[];
  };
  owner: boolean;
  externalCustomerId: string;
  setExternalCustomerId: (value: string) => void;
  externalChannel: MarketplaceChannel;
  setExternalChannel: (value: MarketplaceChannel) => void;
  link: MarketplaceMutationState;
  onLink: () => void;
  revoke: MarketplaceMutationState;
  onRevoke: (linkId: string) => void;
}) {
  return (
    <section className="rounded-xl border border-pos-line bg-pos-paper p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="mt-1 text-xl text-pos-ink font-figure font-bold">
            Explicit account links
          </h2>
          <p className="mt-1 text-xs leading-5 text-pos-copy">
            Only deliberate, branch-scoped links connect a marketplace customer
            to this local Customer 360 record. Names and phone numbers are never
            used to merge accounts.
          </p>
        </div>
        <span className="rounded-full bg-pos-wash px-2 py-1 text-xs font-bold text-pos-link">
          {data.links.filter((link) => link.status === "Active").length} active
        </span>
      </div>
      <div className="mt-4 space-y-2">
        {data.links.map((link) => (
          <div
            key={link.id}
            className="rounded-xl border border-pos-line bg-pos-paper p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-pos-ink">
                  {link.channel}
                </p>
                <p className="mt-1 break-all text-xs text-pos-copy">
                  {link.externalCustomerId}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-1 text-xs font-bold ${link.status === "Active" ? "bg-pos-wash text-pos-ink" : "bg-pos-soft text-pos-copy"}`}
                >
                  {link.status}
                </span>
                {owner && link.status === "Active" ? (
                  <button
                    type="button"
                    onClick={() => onRevoke(link.id)}
                    disabled={revoke.isPending}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Revoke
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ))}
        {data.links.length === 0 ? (
          <div className="rounded-xl bg-pos-paper">
            <VisualEmptyState
              kind="customers"
              compact
              title="No marketplace identity linked"
              detail="Linking is deliberate and branch-scoped; names and phone numbers never merge accounts automatically."
            />
          </div>
        ) : null}
      </div>
      {data.orders.length ? (
        <div className="mt-4 border-t border-pos-line pt-4">
          <p className="text-xs font-bold text-pos-link">
            Linked marketplace orders
          </p>
          <div className="mt-2 space-y-2">
            {data.orders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-pos-paper px-3 py-2 text-xs"
              >
                <span className="font-semibold text-pos-ink">
                  {order.orderNumber} · {order.channel}
                </span>
                <span className="text-pos-copy">
                  {order.state} · {order.paymentState}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {owner ? (
        <div className="mt-4 border-t border-pos-line pt-4">
          <p className="text-xs font-bold text-pos-ink">
            Link an external customer account
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-[150px_minmax(0,1fr)_auto]">
            <select
              aria-label="Marketplace customer channel"
              value={externalChannel}
              onChange={(event) =>
                setExternalChannel(event.target.value as MarketplaceChannel)
              }
              className="h-10 rounded-lg border border-pos-line bg-pos-paper px-2 text-xs outline-none focus:ring-2 focus:ring-pos-brand"
            >
              <option value="CUSTOMER_APP">Customer app</option>
              <option value="WEBSITE">Website</option>
              <option value="VENDOR_APP">Vendor app</option>
              <option value="MARKETPLACE">Marketplace</option>
            </select>
            <input
              aria-label="External customer ID"
              value={externalCustomerId}
              onChange={(event) => setExternalCustomerId(event.target.value)}
              placeholder="External customer ID"
              className="h-10 rounded-lg border border-pos-line bg-pos-paper px-3 text-xs outline-none focus:ring-2 focus:ring-pos-brand"
            />
            <button
              type="button"
              onClick={onLink}
              disabled={!externalCustomerId.trim() || link.isPending}
              className="h-10 rounded-lg bg-pos-brand px-3 text-xs font-bold text-white disabled:opacity-50"
            >
              {link.isPending ? "Linking…" : "Link account"}
            </button>
          </div>
          {link.isError ? <ErrorText error={link.error} /> : null}
          {revoke.isError ? <ErrorText error={revoke.error} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function PrivacyControls({
  customerId,
  requests,
  exportState,
  correction,
  setCorrection,
  openRequest,
  completeRequest,
}: {
  customerId: string;
  requests: PrivacyRequest[];
  exportState: ReturnType<typeof useMutation<PrivacyExport, Error, void>>;
  correction: { name: string; phone: string; email: string };
  setCorrection: (value: {
    name: string;
    phone: string;
    email: string;
  }) => void;
  openRequest: ReturnType<
    typeof useMutation<
      PrivacyRequest,
      Error,
      { type: PrivacyRequest["type"]; details?: Record<string, string> }
    >
  >;
  completeRequest: ReturnType<
    typeof useMutation<PrivacyRequest, Error, string>
  >;
}) {
  const open = requests.filter((request) => request.state === "Open");
  const update = (key: keyof typeof correction, value: string) =>
    setCorrection({ ...correction, [key]: value });
  const submitCorrection = () => {
    const details = Object.fromEntries(
      Object.entries(correction).filter(([, value]) => value.trim()),
    ) as Record<string, string>;
    if (Object.keys(details).length)
      openRequest.mutate({ type: "Correction", details });
  };
  return (
    <section className="rounded-xl border border-pos-field bg-pos-paper p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="mt-1 text-xl text-pos-ink font-figure font-bold">
            Data rights & retention
          </h2>
          <p className="mt-1 text-xs leading-5 text-pos-copy">
            Local branch-scoped controls. Accounting references remain; personal
            fields are redacted only after safeguards pass.
          </p>
        </div>
        <ShieldCheck className="h-5 w-5 shrink-0 text-pos-warn" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => exportState.mutate()}
          disabled={exportState.isPending}
          className="rounded-lg bg-pos-brand px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          {exportState.isPending ? "Preparing…" : "Export customer data"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (
              window.confirm(
                "Open an erasure request? This will not remove the customer until an owner completes the request.",
              )
            )
              openRequest.mutate({ type: "Erasure" });
          }}
          disabled={
            open.some((request) => request.type === "Erasure") ||
            openRequest.isPending
          }
          className="rounded-lg border border-rose-300 bg-pos-paper px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50"
        >
          Open erasure request
        </button>
      </div>
      {exportState.data ? (
        <p className="mt-3 rounded-lg bg-pos-paper p-3 text-xs leading-5 text-pos-copy">
          Export {exportState.data.exportId} · checksum{" "}
          <code className="break-all">{exportState.data.checksum}</code>
        </p>
      ) : null}
      <div className="mt-4 rounded-xl border border-pos-line bg-pos-paper p-3">
        <p className="text-xs font-bold text-pos-ink">Correction request</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input
            aria-label="Corrected customer name"
            placeholder="Corrected name"
            value={correction.name}
            onChange={(event) => update("name", event.target.value)}
            className="h-9 rounded-lg border border-pos-line px-2 text-xs outline-none focus:ring-2 focus:ring-pos-brand"
          />
          <input
            aria-label="Corrected customer phone"
            placeholder="Corrected phone"
            value={correction.phone}
            onChange={(event) => update("phone", event.target.value)}
            className="h-9 rounded-lg border border-pos-line px-2 text-xs outline-none focus:ring-2 focus:ring-pos-brand"
          />
          <input
            aria-label="Corrected customer email"
            placeholder="Corrected email"
            value={correction.email}
            onChange={(event) => update("email", event.target.value)}
            className="h-9 rounded-lg border border-pos-line px-2 text-xs outline-none focus:ring-2 focus:ring-pos-brand"
          />
        </div>
        <button
          type="button"
          onClick={submitCorrection}
          disabled={
            !Object.values(correction).some((value) => value.trim()) ||
            openRequest.isPending
          }
          className="mt-2 rounded-lg border border-pos-line px-3 py-2 text-xs font-bold text-pos-link disabled:opacity-50"
        >
          Open correction request
        </button>
      </div>
      {open.length ? (
        <div className="mt-4 space-y-2">
          {open.map((request) => (
            <div
              key={request.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pos-line bg-pos-paper p-3 text-xs"
            >
              <span>
                <strong>{request.type}</strong> request ·{" "}
                {request.requestedAt.slice(0, 10)}
              </span>
              <button
                type="button"
                onClick={() => completeRequest.mutate(request.id)}
                disabled={completeRequest.isPending}
                className="rounded-md bg-pos-brand px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              >
                Complete request
              </button>
            </div>
          ))}
        </div>
      ) : (
        <VisualEmptyState
          kind="customers"
          compact
          title="No open privacy requests"
          detail="Export, correction, or erasure requests will appear here with an evidence trail."
        />
      )}
      {exportState.isError || openRequest.isError || completeRequest.isError ? (
        <p className="mt-3 text-xs text-rose-700">
          {String(
            (exportState.error || openRequest.error || completeRequest.error)
              ?.message || "Privacy action failed.",
          )}
        </p>
      ) : null}
    </section>
  );
}

function AddressEditor({
  initial,
  pending,
  error,
  onCancel,
  onSave,
}: {
  initial: AddressDraft;
  pending: boolean;
  error: unknown;
  onCancel: () => void;
  onSave: (draft: AddressDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const set = (key: keyof AddressDraft, value: string | boolean) =>
    setDraft((current) => ({ ...current, [key]: value }));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
      className="mt-4 rounded-xl border border-pos-field bg-pos-paper p-3"
    >
      <p className="text-xs font-bold text-pos-copy">
        {draft.id ? "Edit address" : "New address"}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Input
          label="Label"
          value={draft.label}
          required
          onChange={(value) => set("label", value)}
        />
        <Input
          label="Address line 1"
          value={draft.line1}
          required
          onChange={(value) => set("line1", value)}
        />
        <Input
          label="Address line 2"
          value={draft.line2}
          onChange={(value) => set("line2", value)}
        />
        <Input
          label="City"
          value={draft.city}
          onChange={(value) => set("city", value)}
        />
        <Input
          label="State"
          value={draft.state}
          onChange={(value) => set("state", value)}
        />
        <Input
          label="Postal code"
          value={draft.postalCode}
          onChange={(value) => set("postalCode", value)}
        />
      </div>
      <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-pos-ink">
        <input
          type="checkbox"
          checked={draft.isDefault}
          onChange={(event) => set("isDefault", event.target.checked)}
          className="accent-pos-brand"
        />
        Use as default pickup/delivery address
      </label>
      {error ? <ErrorText error={error} /> : null}
      <div className="mt-3 flex gap-2">
        <button
          disabled={pending}
          className="rounded-lg bg-pos-brand px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save address"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-pos-line px-3 py-2 text-xs font-semibold text-pos-ink"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function CustomerForm({
  draft,
  setDraft,
  onSubmit,
  error,
  pending,
  submitText,
  includeOpening = false,
  cancel,
}: {
  draft: NewCustomer;
  setDraft: (draft: NewCustomer) => void;
  onSubmit: (event: FormEvent) => void;
  error: unknown;
  pending: boolean;
  submitText: string;
  includeOpening?: boolean;
  cancel?: () => void;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="mt-6 rounded-xl border border-pos-field bg-pos-paper p-5"
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Customer name"
          value={draft.name}
          required
          onChange={(name) => setDraft({ ...draft, name })}
        />
        <Input
          label="Mobile number"
          value={draft.phone}
          required
          onChange={(phone) => setDraft({ ...draft, phone })}
        />
        <Input
          label="Email"
          type="email"
          value={draft.email}
          onChange={(email) => setDraft({ ...draft, email })}
        />
        {includeOpening ? (
          <Input
            label="Opening balance"
            type="number"
            value={draft.openingBalance}
            hint="Positive means amount receivable from customer."
            onChange={(openingBalance) =>
              setDraft({ ...draft, openingBalance })
            }
          />
        ) : null}
        <label className="text-sm font-semibold text-pos-ink">
          Preferred contact
          <select
            value={draft.preferredContact}
            onChange={(event) =>
              setDraft({
                ...draft,
                preferredContact: event.target
                  .value as NewCustomer["preferredContact"],
              })
            }
            className="mt-1.5 h-10 w-full rounded-xl border border-pos-line bg-pos-paper px-3 font-normal outline-none ring-pos-brand focus:ring-2"
          >
            <option>Phone</option>
            <option>WhatsApp</option>
            <option>Email</option>
            <option>None</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-pos-ink">
          Service preferences
          <textarea
            value={draft.servicePreferences}
            onChange={(event) =>
              setDraft({ ...draft, servicePreferences: event.target.value })
            }
            placeholder="e.g. fragrance-free, fold separately"
            className="mt-1.5 min-h-10 w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2 font-normal outline-none ring-pos-brand focus:ring-2"
          />
        </label>
        <label className="md:col-span-2 text-sm font-semibold text-pos-ink">
          Full address
          <textarea
            value={draft.address}
            onChange={(event) =>
              setDraft({ ...draft, address: event.target.value })
            }
            className="mt-1.5 min-h-20 w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 font-normal outline-none ring-pos-brand focus:ring-2"
          />
        </label>
        <label className="md:col-span-2 text-sm font-semibold text-pos-ink">
          Notes
          <textarea
            value={draft.notes}
            onChange={(event) =>
              setDraft({ ...draft, notes: event.target.value })
            }
            className="mt-1.5 min-h-16 w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 font-normal outline-none ring-pos-brand focus:ring-2"
          />
        </label>
        <label className="md:col-span-2 flex items-center gap-2 text-sm font-semibold text-pos-ink">
          <input
            type="checkbox"
            checked={draft.marketingConsent}
            onChange={(event) =>
              setDraft({ ...draft, marketingConsent: event.target.checked })
            }
            className="accent-pos-brand"
          />
          Customer has opted in to marketing communications
        </label>
      </div>
      {error ? <ErrorText error={error} /> : null}
      <div className="mt-5 flex gap-2">
        <button
          disabled={pending}
          className="rounded-xl bg-pos-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : submitText}
        </button>
        {cancel ? (
          <button
            type="button"
            onClick={cancel}
            className="rounded-xl border border-pos-line px-4 py-2.5 text-sm font-semibold text-pos-ink"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
function Input({
  label,
  value,
  onChange,
  type = "text",
  required,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="text-sm font-semibold text-pos-ink">
      {label}
      <input
        type={type}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5 h-10 w-full rounded-xl border border-pos-line bg-pos-paper px-3 font-normal outline-none ring-pos-brand focus:ring-2"
      />
      {hint ? (
        <span className="mt-1 block text-xs font-normal text-pos-copy">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="rounded-xl border border-pos-line bg-pos-paper p-4">
      <p className="text-xs font-bold text-pos-copy">
        {label}
      </p>
      <p className={`mt-2 truncate text-lg font-figure font-bold ${accent}`}>{value}</p>
    </div>
  );
}

const customerStatusOrder = [
  "Booked",
  "Picked Up",
  "In Process",
  "Ready",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
];

function CustomerOrderJourney({ statuses }: { statuses: Record<string, number> }) {
  const rows = customerStatusOrder
    .map((status) => ({ status, count: Number(statuses[status] || 0) }))
    .filter((row) => row.count > 0);
  const additional = Object.entries(statuses)
    .filter(([status, count]) => !customerStatusOrder.includes(status) && Number(count) > 0)
    .map(([status, count]) => ({ status, count: Number(count) }));
  const visible = [...rows, ...additional];
  const total = visible.reduce((sum, row) => sum + row.count, 0);
  const barTone: Record<string, string> = {
    Booked: "bg-pos-brand",
    "Picked Up": "bg-pos-brand",
    "In Process": "bg-pos-brand",
    Ready: "bg-pos-brand",
    "Out for Delivery": "bg-pos-brand",
    Delivered: "bg-[#17151f]",
    Cancelled: "bg-pos-brand",
  };
  return (
    <section className="mt-4 rounded-xl border border-pos-line bg-pos-paper p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-pos-link" />
          <div>
            <h2 className="text-xl text-pos-ink font-figure font-bold">Order status mix</h2>
          </div>
        </div>
        <span className="rounded-full bg-pos-wash px-2.5 py-1 text-xs font-bold text-pos-link">
          {total} recorded order{total === 1 ? "" : "s"}
        </span>
      </div>
      {visible.length ? (
        <div className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {visible.map((row) => (
            <div key={row.status}>
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-semibold text-pos-copy">{row.status}</span>
                <strong className="tabular-nums text-pos-ink">{row.count}</strong>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-pos-soft" aria-hidden="true">
                <div className={`h-full rounded-full ${barTone[row.status] || "bg-pos-soft"}`} style={{ width: `${Math.max(6, Math.round((row.count / total) * 100))}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <VisualEmptyState kind="orders" compact title="No order journey yet" detail="Recorded orders will build this customer status mix over time." />
      )}
    </section>
  );
}

function ErrorText({ error }: { error: unknown }) {
  return (
    <p className="mt-3 text-sm text-rose-700">
      {error instanceof Error
        ? error.message
        : "The customer action could not be completed."}
    </p>
  );
}

function CustomerInsightsPanel({
  data,
  loading,
  error,
}: {
  data?: CustomerInsights;
  loading: boolean;
  error: boolean;
}) {
  if (loading)
    return (
      <section className="mt-5 rounded-xl border border-pos-line bg-pos-paper p-5 text-sm text-pos-copy">
        Calculating branch customer segments…
      </section>
    );
  if (error || !data)
    return (
      <section className="mt-5 rounded-xl border border-dashed border-pos-line bg-pos-paper p-5 text-sm text-pos-danger">
        Customer retention insights are unavailable. No segment or outreach
        recommendation is being assumed.
      </section>
    );
  return (
    <section className="mt-5 rounded-xl border border-pos-line bg-pos-paper p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-pos-link" />
            <p className="text-xs font-bold text-pos-link">
            Customer activity
            </p>
          </div>
          <h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">
            Customer signals
          </h2>
          <p className="mt-1 text-xs leading-5 text-pos-copy">
            A simple view of recent activity. Cancelled orders are excluded.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-pos-soft px-2.5 py-1 text-xs font-bold text-pos-link">
          <UserRound className="h-3.5 w-3.5" />
          {data.summary.totalCustomers} customers
        </span>
      </div>
      <div className="mt-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-brand-600">Order relationship</p>
          <p className="text-xs text-pos-copy">New → repeat → needs attention</p>
        </div>
        <div className="grid gap-px overflow-hidden rounded-xl bg-pos-wash sm:grid-cols-2 lg:grid-cols-4">
          <LifecycleMetric
            label="New"
            value={data.summary.newCustomers}
            detail="First order in the last 30 days"
            icon="new"
            tone="new"
          />
          <LifecycleMetric
            label="Repeat"
            value={data.summary.repeatCustomers}
            detail="Returned for two or more orders"
            icon="repeat"
            tone="repeat"
          />
          <LifecycleMetric
            label="At risk"
            value={data.summary.atRiskCustomers}
            detail="No order for 46–90 days"
            icon="risk"
            tone="risk"
          />
          <LifecycleMetric
            label="Lapsed"
            value={data.summary.lapsedCustomers}
            detail="No order for more than 90 days"
            icon="lapsed"
            tone="lapsed"
          />
        </div>
        <div className="mb-2 mt-5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-brand-600">Profile readiness</p>
          <p className="text-xs text-pos-copy">These are record facts, not tasks or warnings.</p>
        </div>
        <div className="grid gap-px overflow-hidden rounded-xl bg-pos-wash sm:grid-cols-3">
          <LifecycleMetric
            label="No orders"
            value={data.bySegment.no_orders || 0}
            detail="Profile exists, but no booking is recorded"
            icon="none"
            tone="none"
          />
          <LifecycleMetric
            label="Date unknown"
            value={data.bySegment.unknown || 0}
            detail="No reliable latest order date is recorded"
            icon="unknown"
            tone="unknown"
          />
          <LifecycleMetric
            label="Consented"
            value={data.summary.consentedCustomers}
            detail="Marketing permission recorded on profile"
            icon="consented"
            tone="consented"
          />
        </div>
      </div>
    </section>
  );
}

function LifecycleMetric({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: number;
  detail: string;
  icon: "new" | "repeat" | "risk" | "lapsed" | "none" | "unknown" | "consented";
  tone: "new" | "repeat" | "risk" | "lapsed" | "none" | "unknown" | "consented";
}) {
  const styles = {
    new: "text-brand-700",
    repeat: "text-indigo-700",
    risk: "text-amber-700",
    lapsed: "text-rose-700",
    none: "text-slate-600",
    unknown: "text-orange-700",
    consented: "text-emerald-700",
  }[tone];
  const Icon = {
    new: UserPlus,
    repeat: History,
    risk: CircleAlert,
    lapsed: Clock3,
    none: UserRound,
    unknown: CalendarDays,
    consented: ShieldCheck,
  }[icon];
  return (
    <div className="bg-pos-paper p-3.5">
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 stroke-[2.25] ${styles}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-xs font-bold text-pos-copy">{label}</p>
          <p className="mt-1 text-2xl font-semibold leading-none tabular-nums text-pos-ink">{value}</p>
        </div>
      </div>
      <p className="mt-3 text-xs leading-4 text-pos-copy">{detail}</p>
    </div>
  );
}
