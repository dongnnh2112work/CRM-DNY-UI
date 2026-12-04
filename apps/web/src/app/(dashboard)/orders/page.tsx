"use client";

import { AppstoreOutlined, BarsOutlined, DownloadOutlined, SettingOutlined } from "@ant-design/icons";
import { App, Button, Modal, Select, Segmented, Skeleton, Tag, type TableColumnsType } from "antd";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore, type Key } from "react";
import { CashflowAmounts } from "@/components/orders/cashflow-amounts";
import { OrderStageSettingsDrawer } from "@/components/orders/order-stage-settings-drawer";
import { ZaloGroupLink } from "@/components/orders/zalo-group-link";
import { BulkActionBar } from "@/components/shared/bulk-action-bar";
import { DataTable } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageLoading } from "@/components/shared/page-loading";
import { StatusSelect } from "@/components/shared/status-select";
import { UrlQuerySync } from "@/components/shared/url-query-sync";
import { useApiHydrate, useRemoteList } from "@/components/api-hydrator";

const KanbanBoard = dynamic(
  () => import("@/components/shared/kanban-board").then((m) => m.KanbanBoard),
  {
    ssr: false,
    loading: () => <Skeleton active paragraph={{ rows: 10 }} style={{ padding: 16 }} />,
  },
);
import { compareContractNumbers, formatContractNumber } from "@/lib/contract-number";
import { exportRowsToXlsx } from "@/lib/export-xlsx";
import { formatVndDisplay } from "@/lib/format-vnd";
import {
  getOrderLicenseExpirySummary,
  licenseExpiryTagColor,
  licenseWarnMonthsForOrder,
  serviceDisplayName,
} from "@/lib/order-helpers";
import { orderAssigneeOptions } from "@/lib/assignee-options";
import { siblingOrders, allocatePaymentShare } from "@/lib/order-group";
import {
  buildOrderCashflow,
  cashflowForMonth,
  currentYearMonth,
  formatYearMonth,
  type OrderCashflow,
} from "@/lib/order-cashflow";
import {
  loadOrdersViewMode,
  saveOrdersViewMode,
  subscribeOrdersViewMode,
  type OrdersViewMode,
} from "@/lib/orders-view-mode";
import { useOrders } from "@/lib/orders-store";
import { useNotifications } from "@/lib/notifications-store";
import { apiErrorMessage } from "@/lib/http/message";
import { ordersApi } from "@/modules/orders/api";
import { useOrderStatusConfig } from "@/lib/order-status-store";
import { usePayments } from "@/lib/payments-store";
import { useExpenses } from "@/lib/expenses-store";
import { allowMutation, canCreateOrderRecord, canEditPage, canSeeMenuPage, hasPermission, PERMISSION } from "@/lib/rbac";
import { canLoadScope, isListSliceSettled } from "@/lib/route-data-scopes";
import { useSession } from "@/lib/session/session-provider";
import { getStatusMeta } from "@/lib/status-config";
import { isInDateRange, type DateRangeValue } from "@/lib/date-range";
import { matchesTableQuery } from "@/lib/table-search";
import type { Order, OrderStage } from "@/lib/types";
import { useUsers } from "@/lib/users-store";
import { useServices } from "@/lib/services-store";
import { isOrderListOverdue } from "@/lib/overdue-highlight";
import { useT } from "@/lib/use-t";

function compareText(a: string, b: string) {
  return a.localeCompare(b, "vi");
}

const emptyFlow: OrderCashflow = { thu: 0, chi: 0, net: 0, months: [] };

export default function OrdersPage() {
  const t = useT();
  const { message, modal } = App.useApp();
  const { orders, updateOrder } = useOrders();
  const { payments } = usePayments();
  const { expenses } = useExpenses();
  const { services } = useServices();
  const { getMeta, stageOptions } = useOrderStatusConfig();
  const { currentUser, getEffectivePermissions, users } = useUsers();
  const { refreshInbox } = useNotifications();
  const { user: apiUser } = useSession();
  const { listMeta } = useApiHydrate();
  const ordersRemote = useRemoteList("orders");
  const apiPerms = apiUser?.permissions;
  const cashflowReady =
    isListSliceSettled(listMeta.payments, canLoadScope("payments", apiPerms)) &&
    isListSliceSettled(listMeta.expenses, canLoadScope("expenses", apiPerms));
  const perms = currentUser ? getEffectivePermissions(currentUser, { live: Boolean(apiUser) }) : null;
  const canViewStages = canSeeMenuPage({ page: "order_statuses", apiUser, matrix: perms });
  const canEditStages = canEditPage({ page: "order_statuses", apiUser, matrix: perms });
  const canCreateOrder = canCreateOrderRecord(apiUser);
  const canViewContract = !apiUser || hasPermission(apiUser, PERMISSION.contractView);
  const canAssignOrder = allowMutation(apiUser, PERMISSION.orderAssign);
  const canChangeStage = allowMutation(apiUser, PERMISSION.orderChangeStage);
  const viewMode = useSyncExternalStore(
    subscribeOrdersViewMode,
    () => loadOrdersViewMode(apiUser?.id),
    () => "kanban" as const,
  );
  const [userFilter, setUserFilter] = useState<string>("all");
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [dateRange, setDateRange] = useState<DateRangeValue>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([]);
  const applyUrlQuery = useCallback((q: string) => {
    setQuery(q);
    setSelectedRowKeys([]);
  }, []);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState<string>();
  const [exporting, setExporting] = useState(false);
  const [stageDrawerOpen, setStageDrawerOpen] = useState(false);

  const staffUsers = users.filter((u) => u.status === "active");
  const cashflowMonth = monthFilter === "all" ? currentYearMonth() : monthFilter;

  const cashflowByOrder = useMemo(() => {
    const expensesByOrder = new Map<string, typeof expenses>();
    for (const e of expenses) {
      if (!e.orderId) continue;
      const list = expensesByOrder.get(e.orderId) ?? [];
      list.push(e);
      expensesByOrder.set(e.orderId, list);
    }
    const map = new Map<string, OrderCashflow>();
    for (const o of orders) {
      const siblings = siblingOrders(orders, o);
      const groupPay = payments.find(
        (p) => p.orderId === o.id || p.groupedOrderIds?.includes(o.id),
      );
      map.set(
        o.id,
        buildOrderCashflow(allocatePaymentShare(groupPay, o, siblings), expensesByOrder.get(o.id) ?? []),
      );
    }
    return map;
  }, [orders, payments, expenses]);

  const filtered = useMemo(() => {
    let list = [...orders];
    if (userFilter !== "all") list = list.filter((o) => o.assignedUserId === userFilter);
    if (monthFilter !== "all") list = list.filter((o) => o.month === monthFilter);
    if (dateRange?.[0] || dateRange?.[1]) {
      list = list.filter((o) => isInDateRange(o.createdAt, dateRange));
    }
    if (query.trim()) {
      list = list.filter((o) =>
        matchesTableQuery(query, [
          o.orderNumber,
          o.customerName,
          o.serviceName,
          o.stage,
          getMeta("orderStage", o.stage).label,
          o.approvalStatus,
          getStatusMeta("approval", o.approvalStatus).label,
          o.reviewerName,
          o.assignedUserName,
          o.submitterName,
          o.ctvName,
          o.channel,
          o.month,
          o.value,
          o.ctvPrice,
          o.needsVat ? "VAT" : "",
          o.contractNumber,
          o.deadline,
          o.vatIssueDeadline,
          o.zaloGroupUrl,
          o.commissionPercent,
          cashflowReady ? cashflowByOrder.get(o.id)?.thu : undefined,
          cashflowReady ? cashflowByOrder.get(o.id)?.chi : undefined,
          o.attachments.filter((a) => !a.deleted).length,
          o.licenseAttachments?.filter((a) => !a.deleted).length,
        ]),
      );
    }
    return list;
  }, [orders, userFilter, monthFilter, dateRange, query, getMeta, cashflowByOrder, cashflowReady]);

  const selectedCount = selectedRowKeys.length;
  const clearSelection = () => setSelectedRowKeys([]);

  const handleMove = async (orderId: string, newStage: OrderStage) => {
    if (!canChangeStage) return false;
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.stage === newStage) return false;
    if (order.stage === "cancelled") {
      message.warning(t("order.cancelledLocked"));
      return false;
    }
    if (newStage === "cancelled") {
      // Huỷ cần lý do, hoàn tiền và chỉnh lịch thu: làm ở trang chi tiết đơn.
      message.info(t("cancelSvc.useDetail"));
      return false;
    }

    const prev = {
      stage: order.stage,
      approvalStatus: order.approvalStatus,
      pendingTransition: order.pendingTransition,
    };

    // Optimistic: card stays in the dropped column while the API runs.
    updateOrder(orderId, {
      stage: newStage,
      approvalStatus: "none",
      pendingTransition: undefined,
    });

    try {
      await ordersApi.changeStage(orderId, newStage);
      return true;
    } catch (err) {
      updateOrder(orderId, (current) =>
        current.stage === newStage
          ? {
              ...current,
              stage: prev.stage,
              approvalStatus: prev.approvalStatus,
              pendingTransition: prev.pendingTransition,
            }
          : current,
      );
      message.error(apiErrorMessage(err, t("order.stageUpdated")));
      return false;
    }
  };

  const requestStageChange = (order: Order, newStage: OrderStage) => {
    if (newStage === order.stage) return;
    const nextLabel = getMeta("orderStage", newStage).label;
    modal.confirm({
      title: t("order.changeStage", { label: nextLabel }),
      content: `${order.orderNumber} · ${order.customerName}`,
      okText: t("common.confirm"),
      cancelText: t("common.cancel"),
      onOk: async () => {
        const ok = await handleMove(order.id, newStage);
        if (ok) message.success(t("order.stageUpdated"));
      },
    });
  };

  const exportVisible = async () => {
    if (filtered.length === 0) {
      message.warning(t("order.empty"));
      return;
    }
    setExporting(true);
    try {
      const rows = filtered.map((o) => ({
        [t("common.dossier")]: o.orderNumber,
        [t("common.customer")]: o.customerName,
        [t("common.service")]: o.serviceName,
        [t("common.stage")]: o.stage,
        [t("common.value")]: o.value,
        [t("common.owner")]: o.assignedUserName,
      }));
      await exportRowsToXlsx("orders-visible.xlsx", rows);
      message.success(t("order.exported", { count: rows.length }));
    } finally {
      setExporting(false);
    }
  };

  const bulkExport = async () => {
    setExporting(true);
    try {
      const rows = orders
        .filter((o) => selectedRowKeys.includes(o.id))
        .map((o) => ({
          [t("common.dossier")]: o.orderNumber,
          [t("common.customer")]: o.customerName,
          [t("common.service")]: o.serviceName,
          [t("common.stage")]: o.stage,
          [t("common.value")]: o.value,
          [t("common.owner")]: o.assignedUserName,
          [t("order.thuForMonth", { label: formatYearMonth(cashflowMonth) })]: cashflowForMonth(
            cashflowByOrder.get(o.id) ?? emptyFlow,
            cashflowMonth,
          ).thu,
          [t("order.chiForMonth", { label: formatYearMonth(cashflowMonth) })]: cashflowForMonth(
            cashflowByOrder.get(o.id) ?? emptyFlow,
            cashflowMonth,
          ).chi,
          [t("order.thuTotal")]: cashflowByOrder.get(o.id)?.thu ?? 0,
          [t("order.chiTotal")]: cashflowByOrder.get(o.id)?.chi ?? 0,
        }));
      await exportRowsToXlsx(`orders-selected-${Date.now()}.xlsx`, rows);
      message.success(t("order.exported", { count: selectedCount }));
    } finally {
      setExporting(false);
    }
  };

  const bulkAssign = async () => {
    const user = staffUsers.find((u) => u.id === assignUserId);
    if (!user) {
      message.warning(t("common.selectStaffOwner"));
      return;
    }
    try {
      await Promise.all(
        selectedRowKeys.map(async (id) => {
          const orderId = String(id);
          await ordersApi.assign(orderId, user.id);
          updateOrder(orderId, {
            assignedUserId: user.id,
            assignedUserName: user.name,
          });
        }),
      );
      message.success(t("order.assigned", { count: selectedCount, name: user.name }));
      if (user.id !== currentUser?.id) refreshInbox();
      setAssignOpen(false);
      setAssignUserId(undefined);
      clearSelection();
    } catch (err) {
      message.error(apiErrorMessage(err, t("common.assign")));
    }
  };

  const months = [...new Set(orders.map((o) => o.month))].sort();
  const hasActiveFilters =
    Boolean(query.trim()) || userFilter !== "all" || monthFilter !== "all" || Boolean(dateRange?.[0] || dateRange?.[1]);
  const listEmptyDescription =
    hasActiveFilters && orders.length > 0 ? t("common.noResults") : t("order.empty");
  const listEmptyAction =
    hasActiveFilters && orders.length > 0
      ? undefined
      : canCreateOrder
        ? { label: t("common.createOrder"), href: "/orders/new" }
        : undefined;

  const columns: TableColumnsType<Order> = useMemo(
    () => [
    {
      title: t("common.dossier"),
      dataIndex: "orderNumber",
      sorter: (a, b) => compareText(a.orderNumber, b.orderNumber),
      render: (v, r) => {
        const n = siblingOrders(orders, r).length;
        const overdue = isOrderListOverdue({
          stage: r.stage,
          deadline: r.deadline,
          needsVat: r.needsVat,
          vatIssueDeadline: r.vatIssueDeadline,
          licenseTone: getOrderLicenseExpirySummary(r, licenseWarnMonthsForOrder(r, services)).tone,
        });
        return (
          <>
            <Link href={`/orders/${r.id}`}>{v}</Link>
            {overdue ? (
              <Tag color="error" style={{ marginLeft: 6 }}>
                {t("common.overdue")}
              </Tag>
            ) : null}
            {n > 1 ? (
              <Tag style={{ marginLeft: 6 }}>{t("order.groupTag", { count: n })}</Tag>
            ) : null}
          </>
        );
      },
    },
    {
      title: t("common.customer"),
      dataIndex: "customerName",
      sorter: (a, b) => compareText(a.customerName, b.customerName),
    },
    {
      title: t("common.service"),
      dataIndex: "serviceName",
      sorter: (a, b) => compareText(serviceDisplayName(a, services), serviceDisplayName(b, services)),
      render: (_, record) => serviceDisplayName(record, services),
    },
    {
      title: "Zalo",
      dataIndex: "zaloGroupUrl",
      width: 80,
      render: (url?: string) => <ZaloGroupLink url={url} variant="tag" />,
    },
    {
      title: t("common.stage"),
      dataIndex: "stage",
      sorter: (a, b) => compareText(a.stage, b.stage),
      render: (s: OrderStage, r) => (
        <StatusSelect
          module="orderStage"
          value={s}
          disabled={!canChangeStage || s === "cancelled"}
          options={stageOptions.map((opt) => ({ value: opt.value, label: opt.label }))}
          onChange={(v) => requestStageChange(r, v as OrderStage)}
        />
      ),
    },
    ...(canViewContract
      ? [
          {
            title: t("common.contractNo"),
            dataIndex: "contractNumber",
            align: "center" as const,
            sorter: (a: Order, b: Order) => compareContractNumbers(a.contractNumber, b.contractNumber),
            render: (v?: string | number) => formatContractNumber(v),
          },
        ]
      : []),
    {
      title: t("order.issueVat"),
      dataIndex: "needsVat",
      filters: [
        { text: t("common.withVat"), value: true },
        { text: t("common.withoutVat"), value: false },
      ],
      onFilter: (value, record) => record.needsVat === value,
      render: (v: boolean) => (
        <Tag color={v ? "blue" : "default"}>{v ? t("common.withVat") : t("common.withoutVat")}</Tag>
      ),
    },
    {
      title: t("license.expiry"),
      key: "licenseExpiry",
      filters: [
        { text: t("license.expired"), value: "expired" },
        { text: t("license.expiring"), value: "expiring" },
        { text: t("license.ok"), value: "ok" },
        { text: t("license.none"), value: "none" },
      ],
      filterMultiple: true,
      onFilter: (value, record) =>
        getOrderLicenseExpirySummary(record, licenseWarnMonthsForOrder(record, services)).tone ===
        value,
      render: (_, r) => {
        const s = getOrderLicenseExpirySummary(r, licenseWarnMonthsForOrder(r, services));
        return <Tag color={licenseExpiryTagColor(s.tone)}>{s.label}</Tag>;
      },
    },
    {
      title: t("common.file"),
      key: "files",
      align: "center",
      sorter: (a, b) =>
        a.attachments.filter((x) => !x.deleted).length - b.attachments.filter((x) => !x.deleted).length,
      render: (_, r) => r.attachments.filter((a) => !a.deleted).length,
    },
    {
      title: t("common.value"),
      dataIndex: "value",
      align: "center",
      sorter: (a, b) => a.value - b.value,
      render: (v: number) => formatVndDisplay(v),
    },
    {
      title: t("order.cashflowMonthCol", { label: formatYearMonth(cashflowMonth) }),
      key: "cashflowMonth",
      align: "right",
      sorter: (a, b) =>
        cashflowForMonth(cashflowByOrder.get(a.id) ?? emptyFlow, cashflowMonth).thu -
        cashflowForMonth(cashflowByOrder.get(b.id) ?? emptyFlow, cashflowMonth).thu,
      render: (_, r) => {
        if (!cashflowReady) return <CashflowAmounts thu={0} chi={0} loading />;
        const m = cashflowForMonth(cashflowByOrder.get(r.id) ?? emptyFlow, cashflowMonth);
        return <CashflowAmounts thu={m.thu} chi={m.chi} />;
      },
    },
    {
      title: t("order.cashflowCol"),
      key: "cashflowTotal",
      align: "right",
      sorter: (a, b) => (cashflowByOrder.get(a.id)?.thu ?? 0) - (cashflowByOrder.get(b.id)?.thu ?? 0),
      render: (_, r) => {
        if (!cashflowReady) return <CashflowAmounts thu={0} chi={0} loading />;
        const f = cashflowByOrder.get(r.id) ?? emptyFlow;
        return <CashflowAmounts thu={f.thu} chi={f.chi} />;
      },
    },
    {
      title: t("common.owner"),
      dataIndex: "assignedUserName",
      sorter: (a, b) => compareText(a.assignedUserName, b.assignedUserName),
    },
  ],
    [t, stageOptions, requestStageChange, cashflowByOrder, cashflowMonth, cashflowReady, services, orders, canChangeStage, canViewContract],
  );

  return (
    <>
      <UrlQuerySync onQuery={applyUrlQuery} />
      <PageHeader
        breadcrumbs={[{ title: t("nav.orders") }]}
        searchPlaceholder={t("common.searchTable")}
        onSearch={(v) => {
          setQuery(v);
          clearSelection();
        }}
        searchValue={query}
        dateRange={dateRange}
        onDateRangeChange={(v) => {
          setDateRange(v);
          clearSelection();
        }}
        primaryAction={
          canCreateOrder ? { label: t("order.newCta"), href: "/orders/new" } : undefined
        }
      >
        <Select
          value={userFilter}
          onChange={(v) => {
            setUserFilter(v);
            clearSelection();
          }}
          style={{ width: 180 }}
          options={[
            { value: "all", label: t("common.allStaff") },
            ...orderAssigneeOptions(staffUsers, orders),
          ]}
        />
        <Select
          value={monthFilter}
          onChange={(v) => {
            setMonthFilter(v);
            clearSelection();
          }}
          style={{ width: 140 }}
          options={[{ value: "all", label: t("common.allMonths") }, ...months.map((m) => ({ value: m, label: m }))]}
        />
        <Segmented
          value={viewMode}
          onChange={(v) => {
            const next = v as OrdersViewMode;
            saveOrdersViewMode(next, apiUser?.id);
            clearSelection();
          }}
          options={[
            { value: "kanban", icon: <AppstoreOutlined /> },
            { value: "table", icon: <BarsOutlined /> },
          ]}
        />
        <Button icon={<DownloadOutlined />} onClick={() => void exportVisible()}>
          {t("common.export")}
        </Button>
        {canViewStages ? (
          <Button icon={<SettingOutlined />} onClick={() => setStageDrawerOpen(true)}>
            {t("nav.orderStatuses")}
          </Button>
        ) : null}
      </PageHeader>
      {viewMode === "kanban" ? (
        ordersRemote.bootLoading && filtered.length === 0 ? (
          <PageLoading />
        ) : filtered.length === 0 ? (
          <EmptyState description={listEmptyDescription} action={listEmptyAction} />
        ) : (
          <KanbanBoard orders={filtered} groupOrders={orders} onMove={handleMove} />
        )
      ) : (
        <DataTable<Order>
          rowKey="id"
          columns={columns}
          dataSource={filtered}
          loading={exporting}
          columnManagerKey="orders"
          remote={ordersRemote}
          enableRowSelection
          selectedRowKeys={selectedRowKeys}
          onSelectedRowKeysChange={setSelectedRowKeys}
          emptyDescription={listEmptyDescription}
          emptyAction={listEmptyAction}
          onRow={(record) =>
            isOrderListOverdue({
              stage: record.stage,
              deadline: record.deadline,
              needsVat: record.needsVat,
              vatIssueDeadline: record.vatIssueDeadline,
              licenseTone: getOrderLicenseExpirySummary(record, licenseWarnMonthsForOrder(record, services)).tone,
            })
              ? { className: "crm-row-overdue" }
              : {}
          }
          bulkToolbar={
            <BulkActionBar count={selectedCount}>
              <Button size="small" onClick={bulkExport}>
                {t("common.exportExcel")}
              </Button>
              {canAssignOrder ? (
                <Button size="small" onClick={() => setAssignOpen(true)}>
                  {t("common.assign")}
                </Button>
              ) : null}
            </BulkActionBar>
          }
        />
      )}

      <Modal
        title={t("order.assignTitle", { count: selectedCount })}
        open={assignOpen}
        onCancel={() => setAssignOpen(false)}
        onOk={bulkAssign}
        okText={t("common.assign")}
        cancelText={t("common.cancel")}
      >
        <Select
          style={{ width: "100%" }}
          placeholder={t("common.selectStaff")}
          value={assignUserId}
          onChange={setAssignUserId}
          options={staffUsers.map((u) => ({ value: u.id, label: u.name }))}
        />
      </Modal>

      <OrderStageSettingsDrawer
        open={stageDrawerOpen}
        onClose={() => setStageDrawerOpen(false)}
        canEdit={canEditStages}
      />
    </>
  );
}
