"use client";

import { DeleteOutlined, InboxOutlined } from "@ant-design/icons";
import { Alert, App, Button, Col, Form, Input, InputNumber, Row, Select, Space, Typography, Upload } from "antd";
import type { UploadProps } from "antd";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageLoading } from "@/components/shared/page-loading";
import { confirmDiscardIfDirty } from "@/lib/confirm-discard";
import { ds } from "@/lib/design-tokens";
import { useCustomers } from "@/lib/customers-store";
import { formatVndDisplay, vndInputProps } from "@/lib/format-vnd";
import { ACCEPT_FILE_TYPES, getAttachmentType } from "@/lib/order-workflow";
import { useOrders } from "@/lib/orders-store";
import type { Order } from "@/lib/types";
import { allowMutation, PERMISSION } from "@/lib/rbac";
import { useSession } from "@/lib/session/session-provider";
import { useT } from "@/lib/use-t";
import { VAT_TAX_RATES, orderHasContractNumber, vatAmountsFromLines } from "@/lib/vat-helpers";
import { useVat } from "@/lib/vat-store";
import { apiErrorMessage } from "@/lib/http/message";
import { documentsApi } from "@/modules/documents/api";
import { encodeVatFileType } from "@/modules/documents/map-to-ui";
import { vatApi } from "@/modules/vat/api";
import { buildVatDraftBodyForOrder } from "@/modules/vat/create-body";
import { mapApiVatToUi } from "@/modules/vat/map-to-ui";

type VatFormValues = {
  orderId: string;
  customerName: string;
  taxCode?: string;
  taxRate: number;
  lines: { description: string; amount: number }[];
};

export default function NewVatPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewVatPageContent />
    </Suspense>
  );
}

function NewVatPageContent() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<VatFormValues>();
  const { orders } = useOrders();
  const { getById: getCustomer } = useCustomers();
  const { addInvoice, replaceInvoices, invoices } = useVat();
  const { can, user: apiUser } = useSession();
  const canUpload = can(PERMISSION.documentUpload);
  const canCreateVat = allowMutation(apiUser, PERMISSION.vatCreate);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const lines = Form.useWatch("lines", form);
  const taxRate = Form.useWatch("taxRate", form);
  const totals = useMemo(() => vatAmountsFromLines(lines, taxRate ?? 0), [lines, taxRate]);

  const eligibleOrders = useMemo(
    () => orders.filter((order) => order.stage !== "cancelled" && orderHasContractNumber(order)),
    [orders],
  );

  const applyOrder = useCallback(
    (orderId: string) => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) return;
      if (order.stage === "cancelled") {
        message.warning(t("order.vatCancelled"));
        setSelectedOrder(null);
        form.setFieldValue("orderId", undefined);
        return;
      }
      if (!orderHasContractNumber(order)) {
        message.warning(t("order.vatNeedsContract"));
        setSelectedOrder(null);
        form.setFieldValue("orderId", undefined);
        return;
      }
      setSelectedOrder(order);
      const customer = getCustomer(order.customerId);
      form.setFieldsValue({
        customerName: order.customerName,
        taxCode: customer?.taxCode ?? "",
        taxRate: form.getFieldValue("taxRate") ?? 10,
        lines: [
          { description: order.serviceName, amount: order.value },
          { description: "", amount: 0 },
        ],
      });
    },
    [form, getCustomer, message, orders, t],
  );

  useEffect(() => {
    const orderId = searchParams.get("orderId");
    if (!orderId || orders.length === 0) return;
    if (form.getFieldValue("orderId")) return;
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.stage === "cancelled" || !orderHasContractNumber(order)) {
      if (order?.stage === "cancelled") message.warning(t("order.vatCancelled"));
      else if (order) message.warning(t("vat.noContractBody"));
      return;
    }
    form.setFieldValue("orderId", orderId);
    applyOrder(orderId);
  }, [applyOrder, form, message, orders, searchParams, t]);

  if (!canCreateVat) {
    return (
      <EmptyState
        description={t("common.noPermission")}
        action={{ label: t("common.back"), href: "/vat" }}
      />
    );
  }

  return (
    <>
      <PageHeader breadcrumbs={[{ title: t("nav.vat"), href: "/vat" }, { title: t("vat.newTitle") }]} />
      <Form
        form={form}
        layout="vertical"
        scrollToFirstError
        style={{ maxWidth: ds.formPageMaxWidth, padding: 24 }}
        initialValues={{
          taxRate: 10,
          lines: [
            { description: "", amount: 0 },
            { description: "", amount: 0 },
          ],
        }}
        onFinish={async (values) => {
          setSaving(true);
          try {
            const order = orders.find((o) => o.id === values.orderId);
            if (!order) {
              message.error(t("vat.orderNotFound"));
              return;
            }
            if (!orderHasContractNumber(order)) {
              message.error(t("order.vatNeedsContract"));
              return;
            }
            const computed = vatAmountsFromLines(values.lines, values.taxRate);
            // Lines stay on the form to compute net/tax/total. They are not posted:
            // the API rejects an array (`lines must be an object`).
            const draft = buildVatDraftBodyForOrder(order, {
              invoiceNumber: `VAT-${Date.now()}`,
              netAmount: computed.amount,
              vatAmount: computed.taxAmount,
              grossAmount: computed.totalAmount,
              customerName: values.customerName || order.customerName,
              customerTaxCode: values.taxCode,
              vatRate: values.taxRate,
            });
            if (!draft.ok) {
              message.error(t("order.vatCancelled"));
              return;
            }
            const created = await vatApi.create(draft.body);
            replaceInvoices([
              mapApiVatToUi(created, order.orderNumber, order.contractNumber),
              ...invoices,
            ]);
            if (pendingFiles.length > 0) {
              const fileType = encodeVatFileType(created.id);
              const results = await Promise.allSettled(
                pendingFiles.map((file) => documentsApi.upload(file, { orderId: order.id, fileType })),
              );
              const failed = results.filter((r) => r.status === "rejected").length;
              if (failed > 0) {
                message.warning(t("vat.filesPartial", { failed, total: pendingFiles.length }));
              }
            }
            message.success(t("vat.createdDraft"));
            router.push(`/vat/${created.id}`);
          } catch (err) {
            message.error(apiErrorMessage(err, t("vat.createdDraft")));
          } finally {
            setSaving(false);
          }
        }}
      >
        <Form.Item
          name="orderId"
          label={t("vat.selectOrder")}
          rules={[{ required: true, message: t("vat.selectOrder") }]}
          extra={t("vat.selectOrderExtra")}
        >
          <Select
            showSearch
            optionFilterProp="label"
            onChange={applyOrder}
            notFoundContent={eligibleOrders.length === 0 ? t("vat.noOrdersWithContract") : undefined}
            options={eligibleOrders.map((o) => ({
              value: o.id,
              label: `${o.orderNumber}${t("vat.contractSuffix", { n: String(o.contractNumber) })} — ${o.customerName}`,
            }))}
          />
        </Form.Item>
        {selectedOrder && (
          <Alert
            message={t("vat.autoFillFrom", {
              orderNumber: selectedOrder.orderNumber,
              contractSuffix:
                selectedOrder.contractNumber != null
                  ? t("vat.contractSuffix", { n: selectedOrder.contractNumber })
                  : "",
            })}
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
          />
        )}
        <Form.Item name="customerName" label={t("vat.customerName")}>
          <Input disabled />
        </Form.Item>
        <Form.Item label={t("common.contractNo")}>
          <Input disabled value={selectedOrder?.contractNumber != null ? String(selectedOrder.contractNumber) : "—"} />
        </Form.Item>
        <Form.Item name="taxCode" label={t("common.taxCode")}>
          <Input />
        </Form.Item>

        <Typography.Text strong style={{ display: "block", marginBottom: 8 }}>
          {t("vat.invoiceContent")}
        </Typography.Text>
        <Row gutter={16}>
          <Col span={16}>
            <Form.Item
              name={["lines", 0, "description"]}
              label={t("vat.line1")}
              rules={[{ required: true, message: t("vat.enterLine1") }]}
            >
              <Input placeholder={t("vat.line1Placeholder")} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name={["lines", 0, "amount"]} label={t("vat.lineAmount")}>
              <InputNumber {...vndInputProps} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={16}>
            <Form.Item name={["lines", 1, "description"]} label={t("vat.line2")}>
              <Input placeholder={t("vat.line2Placeholder")} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name={["lines", 1, "amount"]} label={t("vat.lineAmount")}>
              <InputNumber {...vndInputProps} />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          name="taxRate"
          label={t("vat.taxRate")}
          rules={[{ required: true, message: t("vat.selectTaxRate") }]}
        >
          <Select
            options={VAT_TAX_RATES.map((rate) => ({
              value: rate,
              label: `${rate}%`,
            }))}
          />
        </Form.Item>
        <Form.Item label={t("vat.goodsAmount")}>
          <InputNumber
            {...vndInputProps}
            value={totals.amount}
            onChange={(v) => {
              const next = Math.max(0, Number(v) || 0);
              const line1Raw = Number(form.getFieldValue(["lines", 1, "amount"])) || 0;
              const line1 = Math.min(line1Raw, next);
              form.setFieldValue(["lines", 0, "amount"], next - line1);
              form.setFieldValue(["lines", 1, "amount"], line1);
            }}
          />
        </Form.Item>
        <Form.Item label={t("vat.taxAmount")}>
          <Input disabled value={formatVndDisplay(totals.taxAmount)} />
        </Form.Item>
        <Form.Item label={t("vat.total")}>
          <Input disabled value={formatVndDisplay(totals.totalAmount)} />
        </Form.Item>
        <Typography.Text strong style={{ display: "block", marginBottom: 8 }}>
          {t("vat.files")}
        </Typography.Text>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t("vat.docsIntro")}
        </Typography.Paragraph>
        <Upload.Dragger
          accept={ACCEPT_FILE_TYPES}
          fileList={[]}
          showUploadList={false}
          multiple
          disabled={!canUpload || !selectedOrder || saving}
          beforeUpload={((file: File) => {
            if (!canUpload) {
              message.error(t("docs.needUploadPerm"));
              return Upload.LIST_IGNORE;
            }
            if (!selectedOrder) {
              message.warning(t("vat.selectOrder"));
              return Upload.LIST_IGNORE;
            }
            if (getAttachmentType(file.name) === "other") {
              message.error(t("file.allowedTypes"));
              return Upload.LIST_IGNORE;
            }
            setPendingFiles((prev) => [...prev, file]);
            return Upload.LIST_IGNORE;
          }) as UploadProps["beforeUpload"]}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">{t("docs.drop")}</p>
          <p className="ant-upload-hint">{t("docs.uploadHint")}</p>
        </Upload.Dragger>
        {pendingFiles.length > 0 ? (
          <div style={{ marginTop: 8, marginBottom: 16, display: "flex", flexDirection: "column", gap: 4 }}>
            {pendingFiles.map((file, index) => (
              <div key={`${file.name}-${index}`} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0 }}>{file.name}</span>
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  disabled={saving}
                  onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== index))}
                />
              </div>
            ))}
          </div>
        ) : (
          <div style={{ height: 16 }} />
        )}
        <Space>
          <Button
            onClick={() => confirmDiscardIfDirty(modal, form, () => router.push("/vat"))}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button type="primary" htmlType="submit" loading={saving} disabled={saving}>
            {t("common.createVat")}
          </Button>
        </Space>
      </Form>
    </>
  );
}
