"use client";

import { PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Checkbox, DatePicker, Descriptions, Form, Input, InputNumber, Modal, Select, Space, Tabs, Tag, Tooltip, Typography } from "antd";
import dayjs from "dayjs";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CancelServiceModal } from "@/components/orders/cancel-service-modal";
import { OrderDiscussion } from "@/components/orders/order-discussion";
import { OrderDocuments } from "@/components/orders/order-documents";
import { OrderExpensesPanel } from "@/components/orders/order-expenses-panel";
import { LicenseUpload } from "@/components/orders/license-upload";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageLoading } from "@/components/shared/page-loading";
import { StatusSelect } from "@/components/shared/status-select";
import { confirmDiscardIfDirty } from "@/lib/confirm-discard";
import { useCustomers } from "@/lib/customers-store";
import { contractNumberLabel, formatContractNumber, numericContractNumber } from "@/lib/contract-number";
import {
  lookupContractNumber,
  lookupCustomerName,
  lookupServiceName,
  lookupUserName,
  rememberContractNumber,
  rememberUserName,
  resolveEntityLookups,
} from "@/lib/entity-lookups";
import { DISPLAY_DATE_FORMAT, formatDisplayDate, formatDisplayDateTime, toStorageDate } from "@/lib/format-date";
import { formatVndDisplay } from "@/lib/format-vnd";
import {
  deadlineFromService,
  getOrderLicenseExpirySummary,
  hasHydratedName,
  isContractNumberTaken,
  licenseExpiryTagColor,
  licenseWarnMonthsForOrder,
  nextContractNumber,
  serviceDisplayName,
} from "@/lib/order-helpers";
import { ds } from "@/lib/design-tokens";
import { isOrderDiscussionDeepLink, resolveOrderDetailTab } from "@/lib/order-detail-tab";
import { allocatePaymentShare, contractMoneyView, nextSiblingDossierNumber, siblingOrders } from "@/lib/order-group";
import { moneyAmountIssue, signedVndInputProps } from "@/lib/input-validators";
import {
  commissionMembersIssue,
  effectiveCommissionMembers,
  followAssigneeInMembers,
  sameCommissionMembers,
} from "@/lib/commission-members";
import {
  CommissionMembersField,
  CommissionMembersSummary,
  commissionIssueMessageKey,
} from "@/components/orders/commission-members-field";
import { countLabel } from "@/lib/count-label";
import { runExclusive } from "@/lib/save-lock";
import { useOrders } from "@/lib/orders-store";
import { useNotifications } from "@/lib/notifications-store";
import { apiErrorMessage } from "@/lib/http/message";
import { ApiError } from "@/lib/http/errors";
import {
  firstUsableLabel,
  resolveCatalogEntity,
  useOrderFormCatalogs,
  usePickableUsers,
  withCurrentSelectOption,
} from "@/lib/order-form-catalogs";
import { unwrapList } from "@/lib/http/paging";
import { useApiHydrate, useApiRefresh } from "@/components/api-hydrator";
import { applyOrderDetailFinance, reloadOrderFinance } from "@/lib/load-api-data";
import { canLoadScope, isListSliceSettled } from "@/lib/route-data-scopes";
import { useExpenses } from "@/lib/expenses-store";
import { ordersApi, type CancelOrderResult } from "@/modules/orders/api";
import { deadlineOmittedOnCreate, mapApiOrderToUi, mapUiOrderToCreateApi, mapUiOrderToUpdateApi } from "@/modules/orders/map-to-ui";
import { orderUpdateErrorMessage } from "@/modules/orders/save-error";
import { placeholderContractNumber } from "@/modules/orders/dossier-catalog";
import {
  applyContractSync,
  planContractSync,
  rememberedUnlinkedContractId,
  rememberUnlinkedContractId,
  resolveContractForUnlinkedOrder,
  type ContractSyncPlan,
} from "@/modules/orders/sync-contract";
import { contractsApi } from "@/modules/contracts/api";
import { documentsApi, type ApiDocument } from "@/modules/documents/api";
import {
  isLicenseDocument,
  isVatDocument,
  mapApiDocumentToAttachment,
} from "@/modules/documents/map-to-ui";
import { useOrderStatusConfig } from "@/lib/order-status-store";
import { usePayments } from "@/lib/payments-store";
import { useServices } from "@/lib/services-store";
import type { CommissionMember, Order, OrderStage } from "@/lib/types";
import { allowMutation, canSeeMenuPage, hasPermission, PERMISSION } from "@/lib/rbac";
import { useSession } from "@/lib/session/session-provider";
import { useUsers } from "@/lib/users-store";
import { orderHasContractNumber } from "@/lib/vat-helpers";
import { useT } from "@/lib/use-t";

/** Prefer lookup / human name; hide raw UUID fallbacks in the UI. */
function personLabel(name?: string | null, id?: string | null) {
  if (name && name !== id) return name;
  return "—";
}

function userOptionLabel(name: string, email?: string | null) {
  return (
    <div style={{ lineHeight: 1.2 }}>
      <div>{name}</div>
      {email ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {email}
        </Typography.Text>
      ) : null}
    </div>
  );
}

function withResolvedOrderNames(order: Order): Order {
  const fromContract = order.contractId ? contractNumberLabel(lookupContractNumber(order.contractId)) : undefined;
  return {
    ...order,
    customerName: lookupCustomerName(order.customerId) || order.customerName,
    serviceName: lookupServiceName(order.serviceId) || order.serviceName,
    assignedUserName: lookupUserName(order.assignedUserId) || order.assignedUserName,
    submitterName: lookupUserName(order.submitterId) || order.submitterName,
    reviewerName: order.reviewerId
      ? lookupUserName(order.reviewerId) || order.reviewerName
      : order.reviewerName,
    contractNumber: fromContract ?? contractNumberLabel(order.contractNumber),
  };
}

function keepContractNumber(mapped: Order, prev: Order | null): Order {
  return {
    ...mapped,
    contractNumber:
      contractNumberLabel(mapped.contractNumber) ??
      (prev?.id === mapped.id ? prev.contractNumber : undefined),
  };
}

type ScreenBoot =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "missing" }
  | { status: "error"; message: string };

/** Dedupe Strict Mode double-mount so order/docs each hit the network once. */
const orderDetailInflight = new Map<
  string,
  Promise<Awaited<ReturnType<typeof ordersApi.getDetail>>>
>();
const orderGetInflight = new Map<string, Promise<Awaited<ReturnType<typeof ordersApi.get>>>>();
const orderDocsInflight = new Map<
  string,
  Promise<Awaited<ReturnType<typeof documentsApi.list>>>
>();

function loadOrderDetail(orderId: string) {
  const hit = orderDetailInflight.get(orderId);
  if (hit) return hit;
  const pending = ordersApi.getDetail(orderId).finally(() => {
    orderDetailInflight.delete(orderId);
  });
  orderDetailInflight.set(orderId, pending);
  return pending;
}

function loadOrderGet(orderId: string) {
  const hit = orderGetInflight.get(orderId);
  if (hit) return hit;
  const pending = ordersApi.get(orderId).finally(() => {
    orderGetInflight.delete(orderId);
  });
  orderGetInflight.set(orderId, pending);
  return pending;
}

function loadOrderDocs(orderId: string) {
  const hit = orderDocsInflight.get(orderId);
  if (hit) return hit;
  const pending = documentsApi.list({ orderId, pageSize: 50 }).finally(() => {
    orderDocsInflight.delete(orderId);
  });
  orderDocsInflight.set(orderId, pending);
  return pending;
}

function attachmentsFromDocs(docs: ApiDocument[], userName: Map<string, string>) {
  const mapDoc = (d: ApiDocument) => {
    try {
      return mapApiDocumentToAttachment(d, userName.get(d.uploadedByUserId));
    } catch {
      return null;
    }
  };
  return {
    work: docs
      .filter((d) => !isLicenseDocument(d) && !isVatDocument(d))
      .map(mapDoc)
      .filter((row) => row != null),
    licenses: docs.filter((d) => isLicenseDocument(d)).map(mapDoc).filter((row) => row != null),
  };
}

function OrderDetailPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { message, modal } = App.useApp();
  const { status: sessionStatus, can, user: sessionUser } = useSession();
  const canViewDiscussion = can(PERMISSION.orderView);
  const canChangeStage = allowMutation(sessionUser, PERMISSION.orderChangeStage);
  const canCreateVat = allowMutation(sessionUser, PERMISSION.vatCreate);
  const canAssignPeople = allowMutation(sessionUser, PERMISSION.orderAssign);
  const canEditCommission = allowMutation(sessionUser, PERMISSION.commissionEdit);
  const canUpdateContract = allowMutation(sessionUser, PERMISSION.contractUpdate);
  const canViewContract = !sessionUser || hasPermission(sessionUser, PERMISSION.contractView);
  const canOpenPayments = canSeeMenuPage({ page: "payments", apiUser: sessionUser, matrix: null });
  const requestedTab = searchParams.get("tab");
  const activeTab = resolveOrderDetailTab(requestedTab);
  const discussionRef = useRef<HTMLElement>(null);
  const [discussionHighlight, setDiscussionHighlight] = useState(false);
  const { listMeta } = useApiHydrate();
  const financeListsReady =
    isListSliceSettled(listMeta.orders, canLoadScope("orders", sessionUser?.permissions)) &&
    isListSliceSettled(listMeta.payments, canLoadScope("payments", sessionUser?.permissions));
  const { upsertOrder, orders, isContractTaken } = useOrders();
  const { refreshInbox } = useNotifications();
  const { users } = useUsers();
  const activeUsers = usePickableUsers(users);
  const { stageOptions } = useOrderStatusConfig();
  const { getByOrderId, upsertPayment } = usePayments();
  const { mergeExpensesForOrder } = useExpenses();
  const refreshScopes = useApiRefresh();
  const [cancelOpen, setCancelOpen] = useState(false);
  const { customers } = useCustomers();
  const { services } = useServices();
  const [order, setOrder] = useState<Order | null>(null);
  const orderRef = useRef<Order | null>(null);
  orderRef.current = order;
  const commitOrder = (next: Order) => {
    orderRef.current = next;
    setOrder(next);
    upsertOrder(next);
  };
  const [boot, setBoot] = useState<ScreenBoot>({ status: "loading" });
  const [financeReady, setFinanceReady] = useState(false);
  const payment = order ? getByOrderId(order.id) : undefined;
  const [editOpen, setEditOpen] = useState(false);
  const [addServiceOpen, setAddServiceOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [addingService, setAddingService] = useState(false);
  const [form] = Form.useForm();
  const [addServiceForm] = Form.useForm();
  const needsVatEdit = Form.useWatch("needsVat", form) as boolean | undefined;
  const catalogs = useOrderFormCatalogs(editOpen || addServiceOpen);

  const suggestedHd = useMemo(
    () => nextContractNumber(orders.filter((o) => o.id !== id)),
    [orders, id],
  );

  const setOrderTab = (key: string) => {
    const next = resolveOrderDetailTab(key);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "expenses") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    router.replace(qs ? `/orders/${id}?${qs}` : `/orders/${id}`, { scroll: false });
  };

  useEffect(() => {
    if (sessionStatus !== "authenticated") return;
    if (!isOrderDiscussionDeepLink(requestedTab)) return;
    if (!canViewDiscussion) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      const qs = params.toString();
      router.replace(qs ? `/orders/${id}?${qs}` : `/orders/${id}`, { scroll: false });
      return;
    }
    if (!order?.id) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const node = discussionRef.current;
    if (node) {
      node.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
    setDiscussionHighlight(true);
    const timer = window.setTimeout(() => setDiscussionHighlight(false), reduceMotion ? 1200 : 2200);
    return () => window.clearTimeout(timer);
  }, [canViewDiscussion, id, order?.id, requestedTab, router, searchParams, sessionStatus]);

  const catalogsRef = useRef({ users, customers, services });
  catalogsRef.current = { users, customers, services };
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const permissionsRef = useRef(sessionUser?.permissions);
  permissionsRef.current = sessionUser?.permissions;

  useEffect(() => {
    if (!order || !editOpen) return;
    form.setFieldsValue({
      customerId: order.customerId,
      serviceId: order.serviceId,
      value: order.value,
      commissionMembers: orderMembersForForm(order),
      assignedUserId: order.assignedUserId,
      submitterId: order.submitterId,
      deadline: order.deadline ? dayjs(order.deadline) : null,
      zaloGroupUrl: order.zaloGroupUrl,
      needsVat: order.needsVat,
      contractNumber: numericContractNumber(order.contractNumber),
      notes: order.notes,
    });
  }, [order, editOpen, form]);

  useEffect(() => {
    if (!id || sessionStatus !== "authenticated") return;
    let cancelled = false;
    setFinanceReady(false);

    const seedUserNameCache = () => {
      for (const u of catalogsRef.current.users) {
        if (u.id && u.name) rememberUserName(u.id, u.name);
      }
    };

    const resolveNamesIfNeeded = async (base: Order) => {
      seedUserNameCache();
      const customerIds =
        base.customerId && !hasHydratedName(base.customerName) ? [base.customerId] : [];
      const serviceIds =
        base.serviceId && !hasHydratedName(base.serviceName) ? [base.serviceId] : [];
      const userIds = [
        base.assignedUserId && !hasHydratedName(base.assignedUserName) ? base.assignedUserId : null,
        base.submitterId && !hasHydratedName(base.submitterName) ? base.submitterId : null,
        base.reviewerId && !hasHydratedName(base.reviewerName) ? base.reviewerId : null,
      ].filter(Boolean) as string[];
      const contractIds =
        base.contractId && base.contractNumber == null ? [base.contractId] : [];
      const ctvIds = base.ctvId && !hasHydratedName(base.ctvName) ? [base.ctvId] : [];
      if (!customerIds.length && !serviceIds.length && !userIds.length && !contractIds.length && !ctvIds.length) {
        return;
      }
      const lookup = await resolveEntityLookups(
        { customerIds, serviceIds, userIds, contractIds, ctvIds },
        permissionsRef.current,
      );
      if (cancelled) return;
      if (base.contractId && lookup.contractViewFailures > 0) {
        message.warning(t("order.contractViewFailed"));
      }
      const prev = orderRef.current;
      if (!prev || prev.id !== base.id) return;
      commitOrder(withResolvedOrderNames(prev));
    };

    setBoot({ status: "loading" });
    orderRef.current = null;
    setOrder(null);
    if (ordersRef.current.some((o) => o.id === id)) seedUserNameCache();

    const mapApiOrder = (apiOrder: Parameters<typeof mapApiOrderToUi>[0]) => {
      const { users: catalogUsers, customers: catalogCustomers, services: catalogServices } =
        catalogsRef.current;
      const userName = new Map(catalogUsers.map((u) => [u.id, u.name]));
      const customerName = new Map(catalogCustomers.map((c) => [c.id, c.name]));
      const serviceName = new Map(catalogServices.map((s) => [s.id, s.name]));
      for (const u of catalogUsers) {
        if (u.id && u.name) rememberUserName(u.id, u.name);
      }
      return {
        mapped: mapApiOrderToUi(apiOrder, {
          customerName:
            (hasHydratedName(apiOrder.customerName) ? apiOrder.customerName! : undefined) ||
            customerName.get(apiOrder.customerId) ||
            lookupCustomerName(apiOrder.customerId),
          serviceName:
            (hasHydratedName(apiOrder.serviceName) ? apiOrder.serviceName! : undefined) ||
            serviceName.get(apiOrder.serviceId) ||
            lookupServiceName(apiOrder.serviceId),
          assignedUserName:
            (hasHydratedName(apiOrder.assignedUserName) ? apiOrder.assignedUserName! : undefined) ||
            userName.get(apiOrder.assignedUserId) ||
            lookupUserName(apiOrder.assignedUserId),
          submitterName:
            (hasHydratedName(apiOrder.submitterName) ? apiOrder.submitterName! : undefined) ||
            userName.get(apiOrder.submitterUserId) ||
            lookupUserName(apiOrder.submitterUserId),
          reviewerName: apiOrder.reviewerUserId
            ? (hasHydratedName(apiOrder.reviewerName) ? apiOrder.reviewerName! : undefined) ||
              userName.get(apiOrder.reviewerUserId) ||
              lookupUserName(apiOrder.reviewerUserId)
            : undefined,
          contractNumber: contractNumberLabel(lookupContractNumber(apiOrder.contractId)),
        }),
        userName,
      };
    };

    const applyDocs = (mappedId: string, docs: ApiDocument[], userName: Map<string, string>) => {
      const { work, licenses } = attachmentsFromDocs(
        docs.filter((d) => d?.id),
        userName,
      );
      const prev = orderRef.current;
      if (!prev || prev.id !== mappedId) return;
      commitOrder({ ...prev, attachments: work, licenseAttachments: licenses });
    };

    const loadLegacy = async () => {
      const docsPromise = loadOrderDocs(id);
      const apiOrder = await loadOrderGet(id);
      if (cancelled) return;
      if (!apiOrder?.id) {
        setBoot({ status: "missing" });
        return;
      }
      const { mapped, userName } = mapApiOrder(apiOrder);
      const prev = orderRef.current;
      commitOrder(
        keepContractNumber(
          {
            ...mapped,
            attachments: prev?.id === mapped.id ? prev.attachments : mapped.attachments,
            licenseAttachments:
              prev?.id === mapped.id ? prev.licenseAttachments : mapped.licenseAttachments,
          },
          prev,
        ),
      );
      await reloadOrderFinance({
        order: mapped,
        groupOrders: ordersRef.current,
        users: catalogsRef.current.users,
        upsertPayment,
        mergeExpensesForOrder,
        includeSchedule: false,
      });
      if (cancelled) return;
      const docsResult = await docsPromise;
      if (cancelled) return;
      applyDocs(mapped.id, unwrapList(docsResult), userName);
      setFinanceReady(true);
      setBoot({ status: "ready" });
      void resolveNamesIfNeeded(mapped);
    };

    const load = async () => {
      try {
        // Primary: 1× GET /orders/:id/detail (order + schedule + payments + expenses + docs).
        const detail = await loadOrderDetail(id);
        if (cancelled) return;
        const apiOrder = detail?.order;
        if (!apiOrder?.id) {
          setBoot({ status: "missing" });
          return;
        }
        const { mapped, userName } = mapApiOrder(apiOrder);
        const prev = orderRef.current;
        commitOrder(
          keepContractNumber(
            {
              ...mapped,
              attachments: prev?.id === mapped.id ? prev.attachments : mapped.attachments,
              licenseAttachments:
                prev?.id === mapped.id ? prev.licenseAttachments : mapped.licenseAttachments,
            },
            prev,
          ),
        );

        const docs = applyOrderDetailFinance({
          order: mapped,
          groupOrders: ordersRef.current,
          detail,
          upsertPayment,
          mergeExpensesForOrder,
        });
        applyDocs(mapped.id, docs, userName);
        if (cancelled) return;
        setFinanceReady(true);
        setBoot({ status: "ready" });
        void resolveNamesIfNeeded(mapped);
      } catch (err) {
        if (cancelled) return;
        // Detail missing (older BE) → fallback to get + finance + docs.
        if (err instanceof ApiError && err.statusCode === 404) {
          try {
            await loadLegacy();
            return;
          } catch (legacyErr) {
            if (cancelled) return;
            if (
              legacyErr instanceof ApiError &&
              (legacyErr.statusCode === 404 || legacyErr.statusCode === 403)
            ) {
              setBoot({ status: "missing" });
              return;
            }
            setBoot({
              status: "error",
              message: apiErrorMessage(legacyErr, t("common.notFoundOrder")),
            });
            return;
          }
        }
        if (err instanceof ApiError && err.statusCode === 403) {
          setBoot({ status: "missing" });
          return;
        }
        setBoot({ status: "error", message: apiErrorMessage(err, t("common.notFoundOrder")) });
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [id, sessionStatus, upsertOrder, upsertPayment, mergeExpensesForOrder, t]);

  if (
    sessionStatus === "loading" ||
    boot.status === "loading" ||
    (boot.status === "ready" && (!order || !financeListsReady))
  ) {
    return <PageLoading />;
  }
  if (boot.status === "missing" || boot.status === "error" || !order) {
    return (
      <EmptyState
        description={boot.status === "error" ? boot.message : t("common.notFoundOrder")}
        action={{ label: t("common.back"), href: "/orders" }}
      />
    );
  }

  const workFileCount = order.attachments.filter((a) => !a.deleted).length;
  const licenseFileCount = (order.licenseAttachments ?? []).filter((a) => !a.deleted).length;
  const licenseSummary = getOrderLicenseExpirySummary(
    order,
    licenseWarnMonthsForOrder(order, services),
  );
  const siblings = siblingOrders(orders, order);
  const servicePay = allocatePaymentShare(payment, order, siblings);
  const contractMoney = payment ? contractMoneyView(payment, siblings) : null;
  const activeServices = services.filter((s) => s.status === "active");
  const canAddService =
    order.stage !== "cancelled" &&
    (sessionUser
      ? hasPermission(sessionUser, PERMISSION.orderCreate) &&
        (Boolean(order.contractId) || hasPermission(sessionUser, PERMISSION.contractCreate))
      : can(PERMISSION.orderCreate));

  const persist = (next: Order) => {
    commitOrder(next);
  };

  const openAddService = () => {
    addServiceForm.resetFields();
    addServiceForm.setFieldsValue({
      assignedUserId: order.assignedUserId,
      submitterId: order.submitterId,
      commissionMembers: orderMembersForForm(order),
    });
    setAddServiceOpen(true);
  };

  const addServiceToContract = async (values: {
    serviceId?: string;
    value?: number;
    deadline?: unknown;
    assignedUserId?: string;
    submitterId?: string;
    commissionMembers?: CommissionMember[];
  }) => {
    const service = resolveCatalogEntity(services, values.serviceId);
    const assigned = canAssignPeople
      ? resolveCatalogEntity(activeUsers, values.assignedUserId, {
          id: order.assignedUserId,
          name: order.assignedUserName,
        })
      : { id: order.assignedUserId, name: order.assignedUserName ?? "" };
    const submitter = canAssignPeople
      ? resolveCatalogEntity(activeUsers, values.submitterId, {
          id: order.submitterId,
          name: order.submitterName,
        })
      : { id: order.submitterId, name: order.submitterName ?? "" };
    const value = Number(values.value);
    const valueIssue = moneyAmountIssue(values.value);
    if (valueIssue) {
      message.error(valueIssue === "negative" ? t("order.valueNegative") : t("order.valuePositive"));
      return;
    }
    // Không có quyền: không gửi — BE mặc định người phụ trách là Pháp lý 5%.
    const membersForAdd = canEditCommission ? values.commissionMembers : undefined;
    const addMembersProblem = membersForAdd ? commissionMembersIssue(membersForAdd) : null;
    if (addMembersProblem) {
      message.error(t(commissionIssueMessageKey(addMembersProblem)));
      return;
    }
    if (!service || !assigned || !submitter || !Number.isFinite(value)) {
      message.error(t("common.requiredMissing"));
      return;
    }

    if (!order.contractId && sessionUser && !hasPermission(sessionUser, PERMISSION.contractCreate)) {
      message.error(t("order.needContractCreate"));
      return;
    }

    setAddingService(true);
    try {
      let contractId = order.contractId;
      if (!contractId) {
        const contract = await contractsApi.create({
          contractNumber:
            contractNumberLabel(order.contractNumber) ?? placeholderContractNumber(),
          customerId: order.customerId,
          title: `${order.customerName} · ${[...siblings.map((s) => s.serviceName), service.name].join(", ")}`,
        });
        contractId = contract.id;
        persist({ ...order, contractId });
      }

      const orderNumber = nextSiblingDossierNumber(siblings);
      const vatRate = order.needsVat ? 10 : 0;
      const apiOrder = await ordersApi.create(
        mapUiOrderToCreateApi({
          orderNumber,
          contractId,
          customerId: order.customerId,
          serviceId: service.id,
          value,
          assignedUserId: assigned.id,
          submitterUserId: submitter.id,
          vatRate,
          stage: "new",
          commissionMembers: membersForAdd,
        }),
      );
      const mapped = mapApiOrderToUi(apiOrder, {
        customerName: order.customerName,
        serviceName: service.name,
        assignedUserName: assigned.name,
        submitterName: submitter.name,
        contractNumber: order.contractNumber,
      });
      const typedDeadline = toStorageDate(values.deadline);
      const created = {
        ...mapped,
        contractId,
        commissionMembers: mapped.commissionMembers ?? membersForAdd,
        zaloGroupUrl: order.zaloGroupUrl,
        needsVat: order.needsVat,
      };
      upsertOrder(created);
      if (assigned.id !== sessionUser?.id) refreshInbox();
      message.success(t("order.addedService", { number: created.orderNumber, service: service.name }));
      if (deadlineOmittedOnCreate(typedDeadline)) message.warning(t("order.deadlineNotOnCreate"));
      setAddServiceOpen(false);
    } catch (err) {
      message.error(apiErrorMessage(err, t("order.createFailed")));
    } finally {
      setAddingService(false);
    }
  };

  const cancelledOrder = order.stage === "cancelled";

  const canCancelService = can(PERMISSION.orderApprove);

  const openCancel = () => {
    if (!canCancelService) {
      message.warning(t("cancelSvc.needsApprove"));
      return;
    }
    setCancelOpen(true);
  };

  const onServiceCancelled = async (result: CancelOrderResult) => {
    const next: Order = {
      ...order,
      stage: "cancelled",
      approvalStatus: "none",
      pendingTransition: undefined,
      cancelledAt: result.order.cancelledAt ?? new Date().toISOString(),
      cancelledByUserId: result.order.cancelledByUserId ?? sessionUser?.id,
      cancelReason: result.order.cancelReason ?? undefined,
    };
    persist(next);
    try {
      await reloadOrderFinance({
        order: next,
        groupOrders: orders.map((row) => (row.id === next.id ? next : row)),
        users,
        upsertPayment,
        mergeExpensesForOrder,
        force: true,
        includeSchedule: true,
      });
    } catch {
      // Số liệu sẽ được tải lại ở lần làm mới sau.
    }
    void refreshScopes(["vat", "expenses"]).catch(() => undefined);
  };

  const applyStage = async (newStage: OrderStage) => {
    if (order.stage === "cancelled") {
      message.warning(t("order.cancelledLocked"));
      return;
    }
    if (newStage === order.stage) return;
    if (newStage === "cancelled") {
      openCancel();
      return;
    }
    try {
      await ordersApi.changeStage(order.id, newStage);
      persist({
        ...order,
        stage: newStage,
        approvalStatus: "none",
        pendingTransition: undefined,
      });
      message.success(t("order.stageUpdated"));
    } catch (err) {
      message.error(apiErrorMessage(err, t("order.stageUpdated")));
    }
  };

  const requestStageChange = (newStage: OrderStage) => {
    if (!canChangeStage || newStage === order.stage) return;
    if (newStage === "cancelled") {
      openCancel();
      return;
    }
    const nextLabel = stageOptions.find((s) => s.value === newStage)?.label ?? newStage;
    modal.confirm({
      title: t("order.changeStage", { label: nextLabel }),
      okText: t("common.confirm"),
      cancelText: t("common.cancel"),
      onOk: () => applyStage(newStage),
    });
  };

  return (
    <>
      <PageHeader breadcrumbs={[{ title: t("common.order"), href: "/orders" }, { title: order.orderNumber }]}>
        <Space wrap>
          {can(PERMISSION.orderUpdate) ? (
            <Button onClick={() => setEditOpen(true)}>{t("common.edit")}</Button>
          ) : null}
          {canAddService ? (
            <Button icon={<PlusOutlined />} onClick={openAddService}>
              {t("order.addServiceToContract")}
            </Button>
          ) : null}
          {canOpenPayments && !cancelledOrder ? (
            <Button
              type="primary"
              onClick={() => {
                if (payment) router.push(`/payments/${payment.id}`);
                else router.push("/payments");
              }}
            >
              {t("order.payment")}
              {financeReady && servicePay
                ? t("order.shareRemainingLabel", { amount: formatVndDisplay(servicePay.remaining) })
                : financeReady
                  ? ""
                  : " …"}
            </Button>
          ) : null}
          {financeReady && contractMoney && siblings.length > 1 ? (
            <Tag>
              {t("payment.contractRemaining")} {formatVndDisplay(contractMoney.contractRemaining)}
            </Tag>
          ) : null}
          {canCreateVat && !cancelledOrder ? (
            <Tooltip title={!orderHasContractNumber(order) ? t("order.vatNeedsContract") : undefined}>
              <span>
                <Button
                  disabled={!orderHasContractNumber(order)}
                  onClick={() => router.push(`/vat/new?orderId=${order.id}`)}
                >
                  {t("common.createVat")}
                </Button>
              </span>
            </Tooltip>
          ) : null}
          {canCancelService && !cancelledOrder ? (
            <Button danger onClick={openCancel}>
              {siblings.length > 1 ? t("cancelSvc.ok") : t("order.cancelOk")}
            </Button>
          ) : null}
        </Space>
      </PageHeader>
      <div style={{ padding: 16 }}>
        {cancelledOrder && (order.cancelReason || order.cancelledAt) ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message={t("cancelSvc.cancelledInfo", {
              date: formatDisplayDateTime(order.cancelledAt, ""),
              by: order.cancelledByUserId
                ? ` · ${personLabel(lookupUserName(order.cancelledByUserId), order.cancelledByUserId)}`
                : "",
              reason: order.cancelReason ?? "—",
            })}
          />
        ) : null}
        <Space align="center" size="middle" style={{ marginBottom: 16 }} wrap>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {order.orderNumber}
          </Typography.Title>
          <Tooltip title={cancelledOrder ? t("order.cancelledLocked") : undefined}>
            <span>
              <StatusSelect
                module="orderStage"
                value={order.stage}
                disabled={!canChangeStage || cancelledOrder}
                options={stageOptions.map((s) => ({ value: s.value, label: s.label }))}
                onChange={(v) => requestStageChange(v as OrderStage)}
              />
            </span>
          </Tooltip>
          <Tag color={order.needsVat ? "blue" : "default"}>
            {order.needsVat ? t("common.withVat") : t("common.withoutVat")}
          </Tag>
          {canViewContract && contractNumberLabel(order.contractNumber) ? (
            <Tag>{t("order.contractTag", { n: contractNumberLabel(order.contractNumber)! })}</Tag>
          ) : null}
          <Tag color={licenseExpiryTagColor(licenseSummary.tone)}>
            {licenseSummary.label}
            {licenseSummary.earliestExpiresAt ? ` · ${licenseSummary.earliestExpiresAt}` : ""}
          </Tag>
          <Tag>
            {countLabel(workFileCount, t("order.workFilesTagOne"), t("order.workFilesTag", { count: workFileCount }))}
          </Tag>
          {licenseFileCount > 0 && (
            <Tag color="green">
              {countLabel(
                licenseFileCount,
                t("order.licenseCountTagOne"),
                t("order.licenseCountTag", { count: licenseFileCount }),
              )}
            </Tag>
          )}
        </Space>

        <Descriptions bordered column={{ xs: 1, sm: 2 }} size="small" style={{ marginBottom: 16 }}>
          <Descriptions.Item label={t("common.customer")}>
            <Link href={`/customers/${order.customerId}`}>{order.customerName}</Link>
          </Descriptions.Item>
          <Descriptions.Item label={t("common.service")}>
            {serviceDisplayName(order, services)}
          </Descriptions.Item>
          <Descriptions.Item label={t("order.listPriceVnd")}>{formatVndDisplay(order.value)}</Descriptions.Item>
          <Descriptions.Item label={t("order.commissionSplit")}>
            <CommissionMembersSummary members={orderMembersForForm(order)} users={activeUsers} />
          </Descriptions.Item>
          <Descriptions.Item label={t("common.zaloGroup")}>
            {order.zaloGroupUrl ? (
              <Typography.Link href={order.zaloGroupUrl} target="_blank" rel="noopener noreferrer">
                {order.zaloGroupUrl}
              </Typography.Link>
            ) : (
              "—"
            )}
          </Descriptions.Item>
          <Descriptions.Item label={t("order.issueVat")}>{order.needsVat ? t("common.yes") : t("common.no")}</Descriptions.Item>
          <Descriptions.Item label={t("common.contractNo")}>
            {canViewContract ? formatContractNumber(order.contractNumber) : "—"}
          </Descriptions.Item>
          <Descriptions.Item label={t("common.deadline")}>
            {formatDisplayDate(order.deadline)}
          </Descriptions.Item>
          <Descriptions.Item label={t("common.owner")}>
            {personLabel(order.assignedUserName, order.assignedUserId)}
          </Descriptions.Item>
          <Descriptions.Item label={t("common.submitter")}>
            {personLabel(order.submitterName, order.submitterId)}
          </Descriptions.Item>
          <Descriptions.Item label={t("common.createdAt")}>
            {formatDisplayDate(order.createdAt)}
          </Descriptions.Item>
          {order.notes && (
            <Descriptions.Item label={t("common.note")} span={2}>
              {order.notes}
            </Descriptions.Item>
          )}
        </Descriptions>

        {canViewDiscussion ? (
          <section
            id="order-discussion"
            ref={discussionRef}
            aria-labelledby="order-discussion-heading"
            style={{
              marginBottom: 16,
              padding: 16,
              borderRadius: ds.radius.md,
              border: `1px solid ${ds.hairline}`,
              background: discussionHighlight ? ds.selected : ds.surface,
              boxShadow: discussionHighlight ? `0 0 0 3px ${ds.focusRing}` : "none",
              transition: "background-color 0.4s ease, box-shadow 0.4s ease",
              scrollMarginTop: 24,
            }}
          >
            <Typography.Title id="order-discussion-heading" level={5} style={{ margin: "0 0 12px", fontSize: ds.fontSize.body, fontWeight: 600 }}>
              {t("order.discussionTab")}
            </Typography.Title>
            <OrderDiscussion orderId={order.id} canCompose={can(PERMISSION.orderUpdate)} />
          </section>
        ) : null}

        <Tabs
          activeKey={activeTab}
          onChange={setOrderTab}
          items={[
            {
              key: "expenses",
              label: t("order.expensesTab"),
              children: <OrderExpensesPanel order={order} financeReady={financeReady} />,
            },
            {
              key: "documents",
              label: t("order.workFiles", { count: workFileCount }),
              children: (
                <OrderDocuments
                  orderId={order.id}
                  attachments={order.attachments}
                  onChange={(attachments) => persist({ ...order, attachments })}
                  uploaderName={order.submitterName}
                />
              ),
            },
            {
              key: "license",
              label: t("order.licenseFiles", { count: licenseFileCount }),
              children: (
                <div>
                  <Typography.Paragraph type="secondary">{t("license.tabHint")}</Typography.Paragraph>
                  <LicenseUpload
                    orderId={order.id}
                    files={order.licenseAttachments ?? []}
                    onChange={(licenseAttachments) => persist({ ...order, licenseAttachments })}
                    uploaderName={order.submitterName}
                  />
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        title={t("order.editTitle", { number: order.orderNumber })}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        footer={null}
        width={560}
        destroyOnHidden
        styles={{ body: { maxHeight: "70vh", overflowY: "auto" } }}
      >
        <Form
          form={form}
          layout="vertical"
          scrollToFirstError
          onFinishFailed={({ errorFields }) => {
            const commissionError = errorFields.find((field) => field.name.includes("commissionMembers"))?.errors[0];
            if (commissionError) message.error(commissionError);
          }}
          onFinish={async (values) => {
            await runExclusive(savingRef, async () => {
            const customer = resolveCatalogEntity(customers, values.customerId, {
              id: order.customerId,
              name: order.customerName,
            });
            const service = resolveCatalogEntity(services, values.serviceId, {
              id: order.serviceId,
              name: order.serviceName,
            });
            const assigned = canAssignPeople
              ? resolveCatalogEntity(activeUsers, values.assignedUserId, {
                  id: order.assignedUserId,
                  name: order.assignedUserName,
                })
              : { id: order.assignedUserId, name: order.assignedUserName ?? "" };
            const submitter = canAssignPeople
              ? resolveCatalogEntity(activeUsers, values.submitterId, {
                  id: order.submitterId,
                  name: order.submitterName,
                })
              : { id: order.submitterId, name: order.submitterName ?? "" };
            if (!customer || !service || !assigned || !submitter) {
              message.error(t("common.requiredMissing"));
              return;
            }

            if (canUpdateContract && values.needsVat) {
              const hd = numericContractNumber(values.contractNumber);
              if (hd == null) {
                message.error(t("order.enterContractValid"));
                return;
              }
              if (isContractTaken(hd, order.id) || isContractNumberTaken(orders, hd, order.id)) {
                message.error(t("order.contractTaken"));
                return;
              }
            }

            const value = Number(values.value);
            const valueIssue = moneyAmountIssue(values.value);
            if (valueIssue) {
              message.error(valueIssue === "negative" ? t("order.valueNegative") : t("order.valuePositive"));
              return;
            }
            const previousMembers = orderMembersForForm(order);
            const formMembers = canEditCommission
              ? (values.commissionMembers as CommissionMember[] | undefined)
              : undefined;
            const membersChanged = Boolean(formMembers) && !sameCommissionMembers(formMembers, previousMembers);
            const membersProblem = membersChanged ? commissionMembersIssue(formMembers) : null;
            if (membersProblem) {
              message.error(t(commissionIssueMessageKey(membersProblem)));
              return;
            }
            const assigneeChanging = canAssignPeople && assigned.id !== order.assignedUserId;
            const vatRate = values.needsVat ? 10 : 0;
            const deadline = toStorageDate(values.deadline) ?? null;
            const zaloGroupUrl =
              typeof values.zaloGroupUrl === "string" ? values.zaloGroupUrl.trim() || null : null;
            setSaving(true);
            try {
              // Gửi danh sách mới thì đổi người phụ trách trước, để BE không tự chuyển phần Pháp lý sau đó.
              if (assigneeChanging && membersChanged) {
                await ordersApi.assign(order.id, assigned.id);
              }
              await ordersApi.update(
                order.id,
                mapUiOrderToUpdateApi({
                  value,
                  vatRate,
                  notes: values.notes,
                  commissionMembers: membersChanged ? formMembers : undefined,
                  customerId: customer.id,
                  serviceId: service.id,
                  submitterUserId: canAssignPeople ? submitter.id : order.submitterId,
                  deadline,
                  zaloGroupUrl,
                }),
              );
              if (assigneeChanging) {
                if (!membersChanged) await ordersApi.assign(order.id, assigned.id);
                if (assigned.id !== sessionUser?.id) refreshInbox();
              }
              let contractPlan: ContractSyncPlan = canUpdateContract
                ? planContractSync({
                    needsVat: Boolean(values.needsVat),
                    submitted: values.contractNumber,
                    contractId: order.contractId,
                    previous: order.contractNumber,
                    customerId: customer.id,
                    title: `${customer.name || order.customerName} · ${service.name || order.serviceName}`,
                  })
                : { action: "skip" };
              if (contractPlan.action === "invalid") {
                message.error(t("order.enterContractValid"));
                return;
              }
              if (contractPlan.action === "create") {
                const decision = await resolveContractForUnlinkedOrder(contractsApi, {
                  contractNumber: contractPlan.contractNumber,
                  customerId: contractPlan.customerId,
                  title: contractPlan.title,
                  rememberedId: rememberedUnlinkedContractId(order.id),
                });
                if (decision.action === "blocked") {
                  message.error(t("order.contractLinkBlocked"));
                  return;
                }
                contractPlan = decision;
              }
              const synced = await applyContractSync(contractPlan, contractsApi);
              if (!synced.ok) {
                message.error(apiErrorMessage(synced.error, t("order.contractUpdateFailed")));
                return;
              }
              if (synced.contractId && synced.contractNumber) {
                rememberContractNumber(synced.contractId, synced.contractNumber);
              }
              if (!synced.linked && synced.contractId) {
                rememberUnlinkedContractId(order.id, synced.contractId);
              }
              const savedContractNumber =
                synced.contractNumber ??
                contractNumberLabel(values.needsVat ? values.contractNumber : order.contractNumber);

              persist({
                ...order,
                customerId: customer.id,
                customerName: customer.name || order.customerName,
                serviceId: service.id,
                serviceName: service.name || order.serviceName,
                value,
                commissionMembers: membersChanged
                  ? formMembers
                  : assigneeChanging
                    ? followAssigneeInMembers(order.commissionMembers, order.assignedUserId, assigned.id)
                    : order.commissionMembers,
                assignedUserId: canAssignPeople ? assigned.id : order.assignedUserId,
                assignedUserName: canAssignPeople
                  ? assigned.name || order.assignedUserName
                  : order.assignedUserName,
                submitterId: canAssignPeople ? submitter.id : order.submitterId,
                submitterName: canAssignPeople
                  ? submitter.name || order.submitterName
                  : order.submitterName,
                notes: values.notes,
                needsVat: Boolean(values.needsVat),
                contractId: canUpdateContract ? (synced.contractId ?? order.contractId) : order.contractId,
                contractNumber: canUpdateContract ? savedContractNumber : order.contractNumber,
                deadline: deadline ?? undefined,
                zaloGroupUrl: zaloGroupUrl ?? undefined,
                vatIssueDeadline: undefined,
              });
              if (!synced.linked) {
                message.error(t("order.contractUnlinked", { id: synced.contractId ?? "" }));
                return;
              }
              message.success(t("order.updated"));
              setEditOpen(false);
            } catch (err) {
              message.error(orderUpdateErrorMessage(err, t));
            } finally {
              setSaving(false);
            }
            });
          }}
        >
          <Form.Item name="customerId" label={t("common.customer")} rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              loading={catalogs.customersLoading}
              options={withCurrentSelectOption(
                customers.map((c) => ({ value: c.id, label: c.name })),
                {
                  value: order.customerId,
                  label: firstUsableLabel(order.customerName, lookupCustomerName(order.customerId)),
                },
              )}
            />
          </Form.Item>
          <Form.Item name="serviceId" label={t("common.service")} rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              loading={catalogs.servicesLoading}
              onChange={(id) => {
                const svc = services.find((s) => s.id === id);
                if (!svc) return;
                const from = order.createdAt ? new Date(order.createdAt) : new Date();
                form.setFieldValue("deadline", dayjs(deadlineFromService(svc.processingDays, from)));
              }}
              options={withCurrentSelectOption(
                services.map((s) => ({ value: s.id, label: s.name })),
                {
                  value: order.serviceId,
                  label: firstUsableLabel(order.serviceName, lookupServiceName(order.serviceId)),
                },
              )}
            />
          </Form.Item>
          <Form.Item
            name="value"
            label={t("common.listPrice")}
            rules={[
              {
                validator: async (_, value) => {
                  const issue = moneyAmountIssue(value);
                  if (!issue) return;
                  throw new Error(issue === "negative" ? t("order.valueNegative") : t("order.valuePositive"));
                },
              },
            ]}
          >
            <InputNumber {...signedVndInputProps} />
          </Form.Item>
          <CommissionMembersField
            canEdit={canEditCommission}
            users={activeUsers}
            readOnlyMembers={orderMembersForForm(order)}
          />
          <Form.Item name="assignedUserId" label={t("common.owner")} rules={[{ required: true, message: t("order.selectOwner") }]}>
            <Select
              showSearch
              disabled={!canAssignPeople}
              optionFilterProp="label"
              loading={catalogs.usersLoading}
              optionRender={(option) => {
                const data = option.data as { label?: string; email?: string | null };
                return userOptionLabel(String(data.label ?? ""), data.email);
              }}
              options={withCurrentSelectOption(
                activeUsers.map((u) => ({ value: u.id, label: u.name, email: u.email })),
                {
                  value: order.assignedUserId,
                  label: firstUsableLabel(order.assignedUserName, lookupUserName(order.assignedUserId)),
                },
              )}
            />
          </Form.Item>
          <Form.Item name="submitterId" label={t("common.submitter")} rules={[{ required: true }]}>
            <Select
              showSearch
              disabled={!canAssignPeople}
              optionFilterProp="label"
              loading={catalogs.usersLoading}
              options={withCurrentSelectOption(
                activeUsers.map((u) => ({ value: u.id, label: u.name })),
                {
                  value: order.submitterId,
                  label: firstUsableLabel(order.submitterName, lookupUserName(order.submitterId)),
                },
              )}
            />
          </Form.Item>
          <Form.Item name="deadline" label={t("order.deadlineLabel")}>
            <DatePicker style={{ width: "100%" }} format={DISPLAY_DATE_FORMAT} />
          </Form.Item>
          <Form.Item
            name="zaloGroupUrl"
            label={t("common.zaloGroup")}
            rules={[
              {
                validator: async (_, v) => {
                  const s = String(v ?? "").trim();
                  if (!s) return;
                  try {
                    new URL(s);
                  } catch {
                    throw new Error(t("order.invalidUrl"));
                  }
                },
              },
            ]}
          >
            <Input placeholder="https://zalo.me/g/…" />
          </Form.Item>
          <Form.Item name="needsVat" valuePropName="checked">
            <Checkbox
              onChange={(e) => {
                if (e.target.checked && !form.getFieldValue("contractNumber")) {
                  form.setFieldValue("contractNumber", suggestedHd);
                }
              }}
            >
              {t("order.needsVat")}
            </Checkbox>
          </Form.Item>
          {needsVatEdit && (canViewContract || canUpdateContract) ? (
            <Form.Item
              name="contractNumber"
              label={t("common.contractNo")}
              rules={[{ required: canUpdateContract, message: t("order.enterContract") }]}
            >
              <InputNumber min={1} precision={0} style={{ width: "100%" }} disabled={!canUpdateContract} />
            </Form.Item>
          ) : null}
          <Form.Item name="notes" label={t("common.note")}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <Space>
            <Button
              onClick={() => confirmDiscardIfDirty(modal, form, () => setEditOpen(false))}
              disabled={saving}
            >
              {t("common.cancel")}
            </Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={saving}>
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </Space>
        </Form>
      </Modal>

      <Modal
        title={t("order.addServiceTitle", { number: order.orderNumber })}
        open={addServiceOpen}
        onCancel={() => setAddServiceOpen(false)}
        footer={null}
        width={480}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">{t("order.addServiceToContractHint")}</Typography.Paragraph>
        <Form
          form={addServiceForm}
          layout="vertical"
          scrollToFirstError
          onFinishFailed={({ errorFields }) => {
            const commissionError = errorFields.find((field) => field.name.includes("commissionMembers"))?.errors[0];
            if (commissionError) message.error(commissionError);
          }}
          onFinish={(values) => void addServiceToContract(values)}
        >
          <Form.Item
            name="serviceId"
            label={t("common.service")}
            rules={[{ required: true, message: t("order.selectService") }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              loading={catalogs.servicesLoading}
              options={activeServices.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(id) => {
                const svc = services.find((s) => s.id === id);
                if (!svc) return;
                addServiceForm.setFieldValue("deadline", dayjs(deadlineFromService(svc.processingDays)));
              }}
            />
          </Form.Item>
          <Form.Item
            name="value"
            label={t("order.listPriceVnd")}
            rules={[
              {
                validator: async (_, value) => {
                  const issue = moneyAmountIssue(value);
                  if (!issue) return;
                  throw new Error(issue === "negative" ? t("order.valueNegative") : t("order.valuePositive"));
                },
              },
            ]}
          >
            <InputNumber {...signedVndInputProps} />
          </Form.Item>
          <Form.Item name="deadline" label={t("order.deadlineLabel")}>
            <DatePicker style={{ width: "100%" }} format={DISPLAY_DATE_FORMAT} />
          </Form.Item>
          <CommissionMembersField
            canEdit={canEditCommission}
            users={activeUsers}
            readOnlyMembers={orderMembersForForm(order)}
          />
          <Form.Item name="assignedUserId" label={t("common.owner")} rules={[{ required: true, message: t("order.selectOwner") }]}>
            <Select
              showSearch
              disabled={!canAssignPeople}
              optionFilterProp="label"
              loading={catalogs.usersLoading}
              optionRender={(option) => {
                const data = option.data as { label?: string; email?: string | null };
                return userOptionLabel(String(data.label ?? ""), data.email);
              }}
              options={withCurrentSelectOption(
                activeUsers.map((u) => ({ value: u.id, label: u.name, email: u.email })),
                {
                  value: order.assignedUserId,
                  label: firstUsableLabel(order.assignedUserName, lookupUserName(order.assignedUserId)),
                },
              )}
            />
          </Form.Item>
          <Form.Item name="submitterId" label={t("common.submitter")} rules={[{ required: true }]}>
            <Select
              showSearch
              disabled={!canAssignPeople}
              optionFilterProp="label"
              loading={catalogs.usersLoading}
              options={withCurrentSelectOption(
                activeUsers.map((u) => ({ value: u.id, label: u.role ? `${u.name} (${u.role})` : u.name })),
                {
                  value: order.submitterId,
                  label: firstUsableLabel(order.submitterName, lookupUserName(order.submitterId)),
                },
              )}
            />
          </Form.Item>
          <Space>
            <Button onClick={() => setAddServiceOpen(false)} disabled={addingService}>
              {t("common.cancel")}
            </Button>
            <Button type="primary" htmlType="submit" loading={addingService} disabled={addingService}>
              {t("order.addServiceLine")}
            </Button>
          </Space>
        </Form>
      </Modal>
      <CancelServiceModal
        open={cancelOpen}
        order={order}
        siblings={siblings}
        payment={payment}
        onClose={() => setCancelOpen(false)}
        onCancelled={onServiceCancelled}
      />
    </>
  );
}

export default function OrderDetailRoute() {
  return (
    <Suspense fallback={<PageLoading />}>
      <OrderDetailPage />
    </Suspense>
  );
}

/** Danh sách hiện có của đơn; đơn cũ chưa có thì dựng từ người phụ trách + % cũ (trống → 5%). */
function orderMembersForForm(order: Order): CommissionMember[] {
  return effectiveCommissionMembers(order).map((m) => ({
    ...m,
    percent: m.percent ?? 5,
  }));
}
